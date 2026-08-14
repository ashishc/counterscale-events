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
