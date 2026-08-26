import type { LoaderFunctionArgs } from "react-router";
import { getFiltersFromSearchParams, paramsFromUrl } from "~/lib/utils";
import { useEffect } from "react";
import { useFetcher } from "react-router";
import { Card, Group, SimpleGrid, Stack, Text, Tooltip } from "@mantine/core";
import { SearchFilters } from "~/lib/types";
import { requireAuth } from "~/lib/auth";
import { useTimeframeParams } from "~/lib/timeframe-context";
import { resolveTimeframeFromParams } from "~/lib/timeframe";

export async function loader({ context, request }: LoaderFunctionArgs) {
    await requireAuth(request, context.cloudflare.env);
    const { analyticsEngine } = context;
    const { site } = paramsFromUrl(request.url);
    const url = new URL(request.url);
    const tz = url.searchParams.get("timezone") || "UTC";
    const filters = getFiltersFromSearchParams(url.searchParams);
    // absolute window shared by every card on the page
    const { start, end } = resolveTimeframeFromParams(url.searchParams);

    // intentionally parallelize queries by deferring await
    const earliestEvents = analyticsEngine.getEarliestEvents(site);
    const counts = await analyticsEngine.getCounts(site, { start, end }, tz, filters);

    const { earliestEvent, earliestBounce } = await earliestEvents;
    // same window the counts were queried over
    const startDate = start;

    // FOR BACKWARDS COMPAT, ONLY SHOW BOUNCE RATE IF WE HAVE DATE FOR THE ENTIRE QUERY PERIOD
    // -----------------------------------------------------------------------------
    // Bounce rate is a later-introduced metric that may not have been recorded for
    // the full duration of the queried Analite dataset (not possible to backfill
    // data we dont have!)

    // So, cannot reliably show "bounce rate" if bounce data was unavailable for a portion
    // of the query period.

    // To figure out if we can give an answer or not, we inspect the earliest bounce/earliest event
    // data recorded, and determine if our dataset is "complete" for the given query interval.

    const hasSufficientBounceData =
        earliestBounce !== null &&
        earliestEvent !== null &&
        (earliestEvent.getTime() == earliestBounce.getTime() || // earliest event recorded a bounce -- any query is fine
            earliestBounce < startDate); // earliest bounce occurred before start of query period -- this query is fine

    /**
     * Clamped to 0-1.
     *
     * `bounces` accumulates +1 and -1 markers, so with a window that starts
     * mid-session the anti-bounce can arrive without its bounce and the sum goes
     * negative -- which rendered as "-9% bounce rate". A rate outside 0-100% is not
     * a surprising measurement, it is arithmetic leaking through the UI, and it
     * destroys trust in every other number on the page. The timeseries query
     * already corrects this per bucket; this is the same fix for the total.
     */
    const rawBounceRate =
        counts.visitors > 0 ? counts.bounces / counts.visitors : undefined;
    const bounceRate =
        rawBounceRate === undefined
            ? undefined
            : Math.min(1, Math.max(0, rawBounceRate));

    return {
        views: counts.views,
        visitors: counts.visitors,
        bounceRate: bounceRate,
        hasSufficientBounceData,
        // Under an event scope, `views` is the event count and visitors/bounce
        // are structurally zero (event rows carry newVisitor = 0, bounce = 0),
        // so the tiles switch to a single meaningful number.
        eventName: filters.eventName,
    };
}

export const StatsCard = ({
    siteId,
    interval,
    filters,
    timezone,
}: {
    siteId: string;
    interval: string;
    filters: SearchFilters;
    timezone: string;
}) => {
    const dataFetcher = useFetcher<typeof loader>();
    const timeframeParams = useTimeframeParams();
    // serialized so an unmemoized provider value cannot cause a refetch loop
    const timeframeKey = JSON.stringify(timeframeParams);

    const { views, visitors, bounceRate, hasSufficientBounceData, eventName } =
        dataFetcher.data || {};
    const countFormatter = Intl.NumberFormat("en", { notation: "compact" });

    useEffect(() => {
        const params = {
            site: siteId,
            interval,
            timezone,
            ...timeframeParams,
            ...filters,
        };

        dataFetcher.submit(params, {
            method: "get",
            action: `/resources/stats`,
        });
        // NOTE: dataFetcher is intentionally omitted from the useEffect dependency array
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [siteId, interval, filters, timezone, timeframeKey]);

    if (eventName) {
        return (
            <Card>
                <Stack gap={2}>
                    <Text size="xs" c="dimmed" tt="uppercase" fw={600} truncate>
                        {eventName} events
                    </Text>
                    <Text ff="monospace" fw={600} style={{ fontSize: "2rem", lineHeight: 1.1 }}>
                        {views !== undefined ? countFormatter.format(views) : "—"}
                    </Text>
                </Stack>
            </Card>
        );
    }

    return (
        <Card>
            <SimpleGrid cols={{ base: 3 }} spacing="xl">
                <Metric label="Visitors" value={visitors !== undefined ? countFormatter.format(visitors) : "—"} help="First hit of each calendar day, summed over the window. A person visiting on three days counts three times." />
                <Metric label="Views" value={views !== undefined ? countFormatter.format(views) : "—"} help="Every pageview in the window." />
                <Metric
                    label="Bounce rate"
                    value={
                        hasSufficientBounceData
                            ? bounceRate !== undefined
                                ? `${Math.round(bounceRate * 100)}%`
                                : "—"
                            : "n/a"
                    }
                    help={
                        hasSufficientBounceData
                            ? "Share of visitors who left after a single hit."
                            : "Not shown: bounce data does not cover the whole of this window, so any figure would be misleading."
                    }
                />
            </SimpleGrid>
        </Card>
    );
};

/**
 * One headline number.
 *
 * The label carries a tooltip because these three words each hide a definition that
 * changes how the number should be read -- "Visitors" in particular is daily
 * uniques summed, not unique people. A dashboard that states a number without its
 * definition invites confident wrong conclusions.
 */
function Metric({
    label,
    value,
    help,
}: {
    label: string;
    value: string;
    help: string;
}) {
    return (
        <Stack gap={2}>
            <Tooltip label={help} multiline w={260} withArrow position="top-start">
                <Group gap={4} wrap="nowrap" style={{ cursor: "help" }}>
                    <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                        {label}
                    </Text>
                </Group>
            </Tooltip>
            <Text
                ff="monospace"
                fw={600}
                style={{ fontSize: "2rem", lineHeight: 1.1 }}
            >
                {value}
            </Text>
        </Stack>
    );
}
