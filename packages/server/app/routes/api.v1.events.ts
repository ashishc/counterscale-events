import type { LoaderFunctionArgs } from "react-router";

import {
    ApiParamError,
    apiError,
    apiJson,
    parseCommonParams,
    requireApiAuth,
} from "~/lib/api";
import {
    EVENT_AGGREGATES,
    getEventCountsByName,
    getEventPropsCounts,
    getEventTotal,
    getEventValueStats,
    isEventAggregate,
    type EventAggregate,
} from "~/analytics/query.events";

/**
 * GET /api/v1/events?site=&interval=&timezone=&limit=&page=
 *   -> top custom events by count
 *
 * GET /api/v1/events?site=&interval=&eventName=playback_started
 *   -> that event's property payloads, by count
 *
 * Property payloads are stored as the JSON string the client sent, and are
 * grouped as opaque strings (the query layer never parses them), so distinct
 * key orderings count as distinct payloads.
 */
export async function loader({ context, request }: LoaderFunctionArgs) {
    const unauthorized = await requireApiAuth(request, context.cloudflare.env);
    if (unauthorized) return unauthorized;

    let params;
    try {
        params = parseCommonParams(request);
    } catch (err) {
        if (err instanceof ApiParamError) return err.response;
        throw err;
    }

    const { site, interval, window, timezone, filters, limit, page } = params;
    const { analyticsEngine } = context;

    try {
        if (filters.eventName) {
            const [props, total] = await Promise.all([
                getEventPropsCounts(
                    analyticsEngine,
                    site,
                    filters.eventName,
                    window,
                    timezone,
                    filters,
                    page,
                    limit,
                ),
                getEventTotal(analyticsEngine, site, window, timezone, filters),
            ]);

            return apiJson({
                site,
                interval,
                timezone,
                eventName: filters.eventName,
                total,
                properties: props.map(([props, count]) => ({
                    props,
                    count,
                })),
                page,
                sampled: true,
            });
        }

        // ?agg= selects a statistic over the event's numeric value. Unlike the
        // dashboard loader, an unrecognised value is REJECTED rather than defaulting
        // to count: an API caller asking for "p95" and silently receiving occurrence
        // counts would compute something wrong and never know.
        const rawAgg = new URL(request.url).searchParams.get("agg");
        if (rawAgg !== null && !isEventAggregate(rawAgg)) {
            return apiError(
                `Unknown agg "${rawAgg}". Expected one of: ${EVENT_AGGREGATES.join(", ")}`,
                400,
            );
        }
        // Cast is sound: the guard above returned 400 for anything that is neither
        // null nor a valid aggregate. It is needed because with `strictNullChecks`
        // off TypeScript does not track the null out of `rawAgg`, so the narrowing
        // from isEventAggregate does not survive to here.
        const agg = (rawAgg ?? "count") as EventAggregate;

        if (agg !== "count") {
            const rows = await getEventValueStats(
                analyticsEngine,
                site,
                agg,
                window,
                timezone,
                filters,
                page,
                limit,
            );

            return apiJson({
                site,
                interval,
                timezone,
                agg,
                // `count` rides along with every row because a statistic without its
                // sample size cannot be judged — see getEventValueStats.
                events: rows.map(([eventName, stat, count]) => ({
                    eventName,
                    [agg]: stat,
                    count,
                })),
                page,
                sampled: true,
            });
        }

        const events = await getEventCountsByName(
            analyticsEngine,
            site,
            window,
            timezone,
            filters,
            page,
            limit,
        );

        return apiJson({
            site,
            interval,
            timezone,
            agg,
            events: events.map(([eventName, count]) => ({ eventName, count })),
            page,
            sampled: true,
        });
    } catch (err) {
        console.error(err);
        return apiError("Failed to query Analytics Engine", 502);
    }
}
