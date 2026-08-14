import type { LoaderFunctionArgs } from "react-router";

import {
    ApiParamError,
    apiError,
    apiJson,
    parseCommonParams,
    requireApiAuth,
} from "~/lib/api";
import {
    getEventCountsByName,
    getEventPropsCounts,
    getEventTotal,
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
            events: events.map(([eventName, count]) => ({ eventName, count })),
            page,
            sampled: true,
        });
    } catch (err) {
        console.error(err);
        return apiError("Failed to query Analytics Engine", 502);
    }
}
