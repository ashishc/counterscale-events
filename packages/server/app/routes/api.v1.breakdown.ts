import type { LoaderFunctionArgs } from "react-router";

import {
    ApiParamError,
    DIMENSIONS,
    apiError,
    apiJson,
    parseCommonParams,
    requireApiAuth,
    type Dimension,
} from "~/lib/api";
import type { AnalyticsCountResult } from "~/analytics/query";

/**
 * GET /api/v1/breakdown?site=&interval=&dimension=path&limit=&page=
 *
 * Top values for one dimension. Combine with eventName to break a custom event
 * down by page, country, device and so on -- e.g. which pages produce the most
 * playback_started events.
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

    const url = new URL(request.url);
    const rawDimension = url.searchParams.get("dimension");
    if (!rawDimension) {
        return apiError("Missing required parameter: dimension", 400, {
            supported: DIMENSIONS,
        });
    }
    if (!DIMENSIONS.includes(rawDimension as Dimension)) {
        return apiError(`Unsupported dimension: ${rawDimension}`, 400, {
            supported: DIMENSIONS,
        });
    }
    const dimension = rawDimension as Dimension;

    const { site, interval, window, timezone, filters, limit, page } = params;
    const { analyticsEngine } = context;

    try {
        const counts: Record<string, AnalyticsCountResult> =
            await analyticsEngine.getAllCountsByColumn(
                site,
                dimension,
                window,
                timezone,
                filters,
                page,
                limit,
            );

        const rows = Object.entries(counts).map(([value, c]) => ({
            value,
            views: c.views,
            visitors: c.visitors,
        }));

        // busiest first; `views` is the event count when eventName is set
        rows.sort((a, b) => b.views - a.views);

        return apiJson({
            site,
            interval,
            timezone,
            dimension,
            ...(filters.eventName ? { eventName: filters.eventName } : {}),
            rows,
            page,
            sampled: true,
        });
    } catch (err) {
        console.error(err);
        return apiError("Failed to query Analytics Engine", 502);
    }
}
