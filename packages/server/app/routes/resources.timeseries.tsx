import type { LoaderFunctionArgs } from "react-router";
import { getFiltersFromSearchParams, paramsFromUrl } from "~/lib/utils";
import { resolveBucketForMinutes } from "~/lib/buckets";
import { resolveTimeframeFromParams } from "~/lib/timeframe";
import { useEffect } from "react";
import { useFetcher } from "react-router";
import { Card, CardContent } from "~/components/ui/card";
import TimeSeriesChart from "~/components/TimeSeriesChart";
import { SearchFilters } from "~/lib/types";
import { requireAuth } from "~/lib/auth";
import { useTimeframeParams } from "~/lib/timeframe-context";
import type { ViewsGroupedByInterval } from "~/analytics/query";

export async function loader({
    context,
    request,
}: LoaderFunctionArgs) {
    await requireAuth(request, context.cloudflare.env);

    const { analyticsEngine } = context;
    const { site } = paramsFromUrl(request.url);
    const url = new URL(request.url);
    const tz = url.searchParams.get("timezone") || "UTC";
    const filters = getFiltersFromSearchParams(url.searchParams);

    // The window is either a duration preset or an explicit custom range; the
    // bucket options follow the window's real length, not a preset name.
    const timeframe = resolveTimeframeFromParams(url.searchParams);
    const requestedBucket = url.searchParams.get("bucket") ?? undefined;
    // A duration preset keeps its curated default (e.g. a day stays hourly); a
    // custom window has no preset, so it falls back to the length heuristic.
    // Bucket options follow the window's real length -- there is no preset to
    // consult once the viewer can compose an arbitrary relative or absolute window.
    const bucket = resolveBucketForMinutes(timeframe.minutes, requestedBucket);
    const startDate = timeframe.start;
    const endDate = timeframe.end;

    const viewsGroupedByInterval: ViewsGroupedByInterval =
        await analyticsEngine.getViewsGroupedByInterval(
            site,
            bucket.unit,
            startDate,
            endDate,
            tz,
            filters,
            bucket.count,
        );

    const chartData: {
        date: string;
        views: number;
        visitors: number;
        bounceRate: number;
    }[] = [];
    viewsGroupedByInterval.forEach((row) => {
        const { views, visitors, bounces } = row[1];

        chartData.push({
            date: row[0],
            views,
            visitors,
            bounceRate: Math.floor(
                (visitors > 0 ? bounces / visitors : 0) * 100,
            ),
        });
    });

    return {
        chartData: chartData,
        intervalType: bucket.unit,
        bucketId: bucket.id,
        bucketCaption: bucket.caption,
        // the exact window the series covers, so the chart can state it
        rangeStart: startDate.toISOString(),
        rangeEnd: endDate.toISOString(),
        timeframeMode: timeframe.mode,
        // set when a requested custom range was rejected and the duration was used
        timeframeError: timeframe.error,
        windowMinutes: timeframe.minutes,
        // When an event filter is active, getViewsGroupedByInterval is already
        // scoped to that event (see eventScopeSql), so `views` per bucket IS the
        // event count. Pass the name through so the chart can plot a single
        // series at the selected bucket size.
        eventName: filters.eventName,
    };
}

export const TimeSeriesCard = ({
    siteId,
    interval,
    filters,
    timezone,
    bucket: requestedBucket,
}: {
    siteId: string;
    interval: string;
    filters: SearchFilters;
    timezone: string;
    /** requested granularity id from the URL, e.g. "5m"; may be absent or stale */
    bucket?: string;
}) => {
    const dataFetcher = useFetcher<typeof loader>();
    const timeframeParams = useTimeframeParams();
    // serialized so an unmemoized provider value cannot cause a refetch loop
    const timeframeKey = JSON.stringify(timeframeParams);
    const {
        chartData,
        intervalType,
        eventName,
        bucketCaption,
    } = dataFetcher.data || {};

    useEffect(() => {
        const params: Record<string, string> = {
            site: siteId,
            interval,
            timezone,
            ...(filters as Record<string, string>),
        };
        if (requestedBucket) params.bucket = requestedBucket;
        Object.assign(params, timeframeParams);

        dataFetcher.submit(params, {
            method: "get",
            action: `/resources/timeseries`,
        });
        // NOTE: dataFetcher is intentionally omitted from the useEffect dependency array
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [siteId, interval, filters, timezone, requestedBucket, timeframeKey]);

    return (
        <Card>
            {/* overflow-hidden clips the chart's own edge-bleed (PLOT_BLEED in
                TimeSeriesChart), which is ~6px wider than a 390px viewport and
                otherwise gives the whole page a horizontal scrollbar */}
            <CardContent className="overflow-hidden">
                {/* the chart applies its own edge-bleed to the plot only */}
                <div className="h-72">
                    {chartData && (
                        <TimeSeriesChart
                            data={chartData}
                            intervalType={intervalType}
                            eventName={eventName}
                            bucketCaption={bucketCaption}
                        />
                    )}
                </div>
            </CardContent>
        </Card>
    );
};
