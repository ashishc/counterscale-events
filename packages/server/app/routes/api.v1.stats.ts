import type { LoaderFunctionArgs } from "react-router";

import {
    ApiParamError,
    apiError,
    apiJson,
    parseCommonParams,
    requireApiAuth,
} from "~/lib/api";

/**
 * GET /api/v1/stats?site=&interval=&timezone=&eventName=
 *
 * Totals over the range. Without eventName: views, visitors, bounce rate.
 * With eventName: that event's total count (visitors/bounceRate are omitted
 * rather than reported as zero, since they carry no meaning under an event scope).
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

    const { site, interval, window, timezone, filters } = params;
    const { analyticsEngine } = context;

    try {
        const counts = await analyticsEngine.getCounts(
            site,
            window,
            timezone,
            filters,
        );

        if (filters.eventName) {
            return apiJson({
                site,
                interval,
                timezone,
                eventName: filters.eventName,
                count: counts.views,
                sampled: true,
            });
        }

        return apiJson({
            site,
            interval,
            timezone,
            views: counts.views,
            visitors: counts.visitors,
            bounces: counts.bounces,
            bounceRate:
                counts.visitors > 0 ? counts.bounces / counts.visitors : null,
            sampled: true,
        });
    } catch (err) {
        console.error(err);
        return apiError("Failed to query Analytics Engine", 502);
    }
}
