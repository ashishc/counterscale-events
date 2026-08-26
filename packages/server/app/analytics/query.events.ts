import {
    AnalyticsEngineAPI,
    filtersToSql,
    intervalToSql,
    type TimeSelection,
} from "./query";
import { ColumnMappings, sanitizeEventName } from "./schema";
import { SearchFilters } from "~/lib/types";

/**
 * Custom event queries.
 *
 * These live outside query.ts deliberately: query.ts is the file upstream
 * changes most often, so keeping event queries here keeps rebases cheap.
 *
 * Custom events cannot reuse the generic getVisitorCountByColumn /
 * getAllCountsByColumn helpers, because those partition on newVisitor (double1)
 * and event rows are always written with newVisitor = 0.
 *
 * All counts use SUM(_sample_interval) rather than COUNT(), which is what makes
 * them correct in the presence of Analytics Engine sampling.
 */

interface AnalyticsQueryResult<
    SelectionSet extends Record<string, string | number>,
> {
    data: SelectionSet[];
}

/**
 * Aggregations available over a custom event's numeric value — `ev` on the wire,
 * `eventValue` (double4) in the dataset.
 *
 * `count` is the odd one out and stays the default: it aggregates OCCURRENCES and
 * ignores the value entirely, which is what every existing caller wants. The rest
 * describe the value itself, which until now nothing read at all.
 */
export const EVENT_AGGREGATES = [
    "count",
    "sum",
    "avg",
    "p50",
    "p90",
    "p99",
] as const;

export type EventAggregate = (typeof EVENT_AGGREGATES)[number];

export function isEventAggregate(value: unknown): value is EventAggregate {
    return (
        typeof value === "string" &&
        (EVENT_AGGREGATES as readonly string[]).includes(value)
    );
}

/**
 * The SQL for one aggregation, weighted so it stays correct under sampling.
 *
 * SAMPLING IS THE WHOLE DIFFICULTY HERE. Analytics Engine may store one row to
 * represent `_sample_interval` real events, which is why every count in this file is
 * `SUM(_sample_interval)` and not `COUNT()`. The same correction has to be applied to
 * value aggregations, and the naive spellings are all silently wrong:
 *
 *   • `SUM(double4)` undercounts, because a sampled row stands for many events.
 *     Correct: `SUM(double4 * _sample_interval)`.
 *   • `AVG(double4)` weights every stored row equally, so a heavily-sampled bucket
 *     counts the same as an unsampled one. Correct: the sampled total over the
 *     sampled count.
 *   • quantiles need the weighted variant, or the distribution is of STORED rows
 *     rather than of real events.
 *
 * `quantileExactWeighted(q)(column, weight)` is the current spelling in Analytics
 * Engine SQL; `quantileWeighted(q, column, weight)` is a legacy alias with the
 * arguments in one list. Using the modern form deliberately.
 */
function aggregateSql(agg: EventAggregate): string {
    const value = ColumnMappings.eventValue;
    switch (agg) {
        case "count":
            return "SUM(_sample_interval)";
        case "sum":
            return `SUM(${value} * _sample_interval)`;
        case "avg":
            return `SUM(${value} * _sample_interval) / SUM(_sample_interval)`;
        case "p50":
            return `quantileExactWeighted(0.5)(${value}, _sample_interval)`;
        case "p90":
            return `quantileExactWeighted(0.9)(${value}, _sample_interval)`;
        case "p99":
            return `quantileExactWeighted(0.99)(${value}, _sample_interval)`;
    }
}

/**
 * Restricts value aggregations to rows that actually carry a value.
 *
 * WHY, AND THE LIMITATION IT WORKS AROUND. `collect.ts` writes `eventValue: 0` for
 * every event sent without an `ev` param, so the dataset cannot distinguish "no value"
 * from "the value was zero". Left in, those zeros dominate: an event fired 10,000 times
 * without a value and 10 times with a duration would report a p50 and p90 of 0, and an
 * average near zero — technically the mean of the column, and useless.
 *
 * So value aggregations exclude zeros. The cost is that a genuine measurement of zero
 * is dropped, which is the lesser error for the durations and sizes `ev` is used for.
 * Fixing it properly means a "has value" marker at collection time, which would be a
 * schema change and a tracker change.
 *
 * `count` is unaffected — it counts occurrences, where a valueless event is still an
 * occurrence.
 */
function hasValueSql(agg: EventAggregate): string {
    return agg === "count" ? "" : `AND ${ColumnMappings.eventValue} != 0`;
}

/**
 * SQL predicate matching custom-event rows (i.e. everything that is not a pageview).
 *
 * WARNING: event props (blob17) are stored verbatim and therefore may contain
 * quotes. Never interpolate a props value into a query -- group and filter on it
 * server-side, or resolve the escaping question in schema.ts first.
 */
function eventsOnlySql(eventName?: string) {
    if (!eventName) {
        return `AND ${ColumnMappings.eventName} != ''`;
    }
    return `AND ${ColumnMappings.eventName} = '${sanitizeEventName(eventName)}'`;
}

async function readRows<T extends Record<string, string | number>>(
    api: AnalyticsEngineAPI,
    query: string,
): Promise<T[]> {
    const response = await api.query(query);
    if (!response.ok) {
        throw new Error(response.statusText);
    }
    const responseData = (await response.json()) as AnalyticsQueryResult<T>;
    return responseData.data;
}

/**
 * Returns the top custom events by occurrence count, as [eventName, count] tuples.
 */
export async function getEventCountsByName(
    api: AnalyticsEngineAPI,
    siteId: string,
    interval: TimeSelection,
    tz?: string,
    filters: SearchFilters = {},
    page: number = 1,
    limit: number = 10,
): Promise<[eventName: string, count: number][]> {
    const { startIntervalSql, endIntervalSql } = intervalToSql(interval, tz);
    const filterStr = filtersToSql(filters);

    const query = `
        SELECT ${ColumnMappings.eventName} as eventName,
            SUM(_sample_interval) as count
        FROM metricsDataset
        WHERE timestamp >= ${startIntervalSql} AND timestamp < ${endIntervalSql}
            AND ${ColumnMappings.siteId} = '${siteId}'
            ${eventsOnlySql(filters.eventName)}
            ${filterStr}
        GROUP BY eventName
        ORDER BY count DESC
        LIMIT ${limit * page}`;

    const rows = await readRows<{ eventName: string; count: number }>(
        api,
        query,
    );

    // CF AE has no OFFSET clause, so we select up to LIMIT and slice the page out
    return rows
        .slice(limit * (page - 1), limit * page)
        .map((row) => [row.eventName, Number(row.count)]);
}

/**
 * Returns one row per event name: the selected statistic over the event's numeric
 * value, AND the occurrence count behind it, as [eventName, stat, count] tuples.
 *
 * THE COUNT IS NOT OPTIONAL DECORATION. A p99 computed from three events is noise
 * presented as precision, and a reader cannot tell the difference from the number
 * alone. Returning the sample size alongside every statistic is what makes the
 * statistic safe to act on, so it is part of this function's contract rather than a
 * second request the UI might skip.
 *
 * Ordered by the statistic, descending: the reason to look at p99 at all is to find
 * the slowest thing, so the slowest thing goes first.
 *
 * Callers wanting plain occurrence counts should use `getEventCountsByName` — this
 * function excludes valueless events (see `hasValueSql`) and would under-report them.
 */
export async function getEventValueStats(
    api: AnalyticsEngineAPI,
    siteId: string,
    agg: EventAggregate,
    interval: TimeSelection,
    tz?: string,
    filters: SearchFilters = {},
    page: number = 1,
    limit: number = 10,
): Promise<[eventName: string, stat: number, count: number][]> {
    const { startIntervalSql, endIntervalSql } = intervalToSql(interval, tz);
    const filterStr = filtersToSql(filters);

    const query = `
        SELECT ${ColumnMappings.eventName} as eventName,
            ${aggregateSql(agg)} as stat,
            SUM(_sample_interval) as count
        FROM metricsDataset
        WHERE timestamp >= ${startIntervalSql} AND timestamp < ${endIntervalSql}
            AND ${ColumnMappings.siteId} = '${siteId}'
            ${eventsOnlySql(filters.eventName)}
            ${hasValueSql(agg)}
            ${filterStr}
        GROUP BY eventName
        ORDER BY stat DESC
        LIMIT ${limit * page}`;

    const rows = await readRows<{
        eventName: string;
        stat: number;
        count: number;
    }>(api, query);

    // CF AE has no OFFSET clause, so we select up to LIMIT and slice the page out
    return rows
        .slice(limit * (page - 1), limit * page)
        .map((row) => [row.eventName, Number(row.stat), Number(row.count)]);
}

/**
 * Returns the top property payloads for a single named event, as
 * [eventProps, count] tuples. Property payloads are stored JSON-encoded in a
 * single blob, so they are grouped as opaque strings rather than per-key.
 */
export async function getEventPropsCounts(
    api: AnalyticsEngineAPI,
    siteId: string,
    eventName: string,
    interval: TimeSelection,
    tz?: string,
    filters: SearchFilters = {},
    page: number = 1,
    limit: number = 10,
): Promise<[eventProps: string, count: number][]> {
    const { startIntervalSql, endIntervalSql } = intervalToSql(interval, tz);
    const filterStr = filtersToSql(filters);

    const query = `
        SELECT ${ColumnMappings.eventProps} as eventProps,
            SUM(_sample_interval) as count
        FROM metricsDataset
        WHERE timestamp >= ${startIntervalSql} AND timestamp < ${endIntervalSql}
            AND ${ColumnMappings.siteId} = '${siteId}'
            ${eventsOnlySql(eventName)}
            AND ${ColumnMappings.eventProps} != ''
            ${filterStr}
        GROUP BY eventProps
        ORDER BY count DESC
        LIMIT ${limit * page}`;

    const rows = await readRows<{ eventProps: string; count: number }>(
        api,
        query,
    );

    return rows
        .slice(limit * (page - 1), limit * page)
        .map((row) => [row.eventProps, Number(row.count)]);
}

/**
 * Total custom event count over the interval (all event names, or one if filtered).
 */
export async function getEventTotal(
    api: AnalyticsEngineAPI,
    siteId: string,
    interval: TimeSelection,
    tz?: string,
    filters: SearchFilters = {},
): Promise<number> {
    const { startIntervalSql, endIntervalSql } = intervalToSql(interval, tz);
    const filterStr = filtersToSql(filters);

    const query = `
        SELECT SUM(_sample_interval) as count
        FROM metricsDataset
        WHERE timestamp >= ${startIntervalSql} AND timestamp < ${endIntervalSql}
            AND ${ColumnMappings.siteId} = '${siteId}'
            ${eventsOnlySql(filters.eventName)}
            ${filterStr}`;

    const rows = await readRows<{ count: number }>(api, query);
    return rows.length > 0 ? Number(rows[0].count) : 0;
}
