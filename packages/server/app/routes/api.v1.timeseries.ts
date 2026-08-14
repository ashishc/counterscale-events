import type { LoaderFunctionArgs } from "react-router";

import {
    ApiParamError,
    apiError,
    apiJson,
    parseCommonParams,
    requireApiAuth,
} from "~/lib/api";
import { getDateTimeRange } from "~/lib/utils";
import type { ViewsGroupedByInterval } from "~/analytics/query";

/**
 * GET /api/v1/timeseries?site=&interval=&bucket=&timezone=&eventName=
 *
 * Bucketed timeline. `bucket` is one of 1m / 5m / 30m / 1h / 1d; omit it to get
 * the interval's default. Requesting a bucket that is too fine for the interval
 * is a 400 (with the allowed set), not a silent clamp -- an agent should know it
 * did not get the resolution it asked for.
 *
 * Buckets with no data are returned as zeros, so the series is dense and evenly
 * spaced. Timestamps are UTC.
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

    const { site, interval, timezone, bucket, filters } = params;
    const { analyticsEngine } = context;
    const { startDate, endDate } = getDateTimeRange(interval, timezone);

    try {
        const rows: ViewsGroupedByInterval =
            await analyticsEngine.getViewsGroupedByInterval(
                site,
                bucket.unit,
                startDate,
                endDate,
                timezone,
                filters,
                bucket.count,
            );

        const common = {
            site,
            interval,
            timezone,
            bucket: bucket.id,
            bucketMinutes: bucket.minutes,
            start: startDate.toISOString(),
            end: endDate.toISOString(),
            sampled: true,
        };

        if (filters.eventName) {
            // visitors/bounces are structurally zero under an event scope, so
            // they are omitted rather than reported as if measured
            return apiJson({
                ...common,
                eventName: filters.eventName,
                series: rows.map(([timestamp, counts]) => ({
                    timestamp,
                    count: counts.views,
                })),
            });
        }

        return apiJson({
            ...common,
            series: rows.map(([timestamp, counts]) => ({
                timestamp,
                views: counts.views,
                visitors: counts.visitors,
                bounces: counts.bounces,
            })),
        });
    } catch (err) {
        console.error(err);
        return apiError("Failed to query Analytics Engine", 502);
    }
}
