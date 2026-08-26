import { useState } from "react";
import { SegmentedControl, Stack, Text } from "@mantine/core";
import { useFetcher } from "react-router";

import type { LoaderFunctionArgs } from "react-router";

import {
    getFiltersFromSearchParams as getFiltersFromSearchParams,
    paramsFromUrl,
} from "~/lib/utils";
import PaginatedTableCard from "~/components/PaginatedTableCard";
import { SearchFilters } from "~/lib/types";
import { requireAuth } from "~/lib/auth";
import { resolveTimeframeFromParams } from "~/lib/timeframe";
import {
    EVENT_AGGREGATES,
    getEventCountsByName,
    getEventValueStats,
    isEventAggregate,
    type EventAggregate,
} from "~/analytics/query.events";

export async function loader({ context, request }: LoaderFunctionArgs) {
    await requireAuth(request, context.cloudflare.env);
    const { analyticsEngine } = context;

    const { site, page = 1 } = paramsFromUrl(request.url);

    const url = new URL(request.url);
    const tz = url.searchParams.get("timezone") || "UTC";
    const filters = getFiltersFromSearchParams(url.searchParams);
    // absolute window shared by every card on the page
    const { start, end } = resolveTimeframeFromParams(url.searchParams);

    // An unrecognised ?agg= falls back to counts rather than erroring: this loader
    // backs a dashboard card, and a stale bookmarked URL should show something.
    const raw = url.searchParams.get("agg");
    const agg: EventAggregate = isEventAggregate(raw) ? raw : "count";

    const countsByProperty =
        agg === "count"
            ? await getEventCountsByName(
                  analyticsEngine,
                  site,
                  { start, end },
                  tz,
                  filters,
                  Number(page),
              )
            : await getEventValueStats(
                  analyticsEngine,
                  site,
                  agg,
                  { start, end },
                  tz,
                  filters,
                  Number(page),
              );

    return { countsByProperty, page: Number(page), agg };
}

/** Labels for the switcher. Short enough that all six fit without wrapping. */
const AGG_LABELS: Record<EventAggregate, string> = {
    count: "Count",
    sum: "Sum",
    avg: "Avg",
    p50: "p50",
    p90: "p90",
    p99: "p99",
};

/**
 * One line of plain English per statistic, because a dashboard is read by people who
 * did not build it and "p90" is jargon. Shown under the control for the selected
 * option only — a permanent legend for all six would be clutter.
 */
const AGG_HELP: Record<EventAggregate, string> = {
    count: "How many times each event happened.",
    sum: "The event values added together.",
    avg: "The average event value.",
    p50: "Half of events were at or below this value.",
    p90: "90% of events were at or below this value. The slow tail starts here.",
    p99: "99% of events were at or below this value — the worst 1% are above it.",
};

/**
 * Formats a statistic for the table.
 *
 * NOT the shared count formatter, which parseInts and compacts: that renders a p50 of
 * 0.85 as "0" and 12,345 as "12K". Measurements need their fraction and their
 * magnitude. Large values still get thousands separators so 12345 is readable, and
 * decimals are kept only where they carry information.
 */
function formatStat(raw: string): string {
    const n = Number(raw);
    if (!Number.isFinite(n)) return "—";
    const decimals = Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 1 ? 1 : 2;
    return n.toLocaleString("en", {
        minimumFractionDigits: 0,
        maximumFractionDigits: decimals,
    });
}

export const EventsCard = ({
    siteId,
    interval,
    filters,
    onFilterChange,
    timezone,
}: {
    siteId: string;
    interval: string;
    filters: SearchFilters;
    onFilterChange: (filters: SearchFilters) => void;
    timezone: string;
}) => {
    // Card-local, deliberately NOT in `filters`: this is how you are looking at the
    // data, not which data you are looking at, and putting it in the shared filter
    // state would leak it into every other card and into the filter badges.
    const [agg, setAgg] = useState<EventAggregate>("count");
    const isValueStat = agg !== "count";

    /**
     * A SEGMENTED CONTROL, NOT A DROPDOWN. Six mutually exclusive options with short
     * labels: showing them all costs one row and one click, where a <select> hides
     * what is available behind two interactions and gives no sense of the choice.
     */
    const switcher = (
        <Stack gap={6}>
            <SegmentedControl
                value={agg}
                onChange={(v) => setAgg(v as EventAggregate)}
                data={EVENT_AGGREGATES.map((option) => ({
                    value: option,
                    label: AGG_LABELS[option],
                }))}
                aria-label="Event statistic"
                size="xs"
                fullWidth={false}
            />
            {/* The help line is sized and coloured to sit under the control without
                competing with it, but it is not optional: "p90" is jargon, and a
                dashboard is read by people who did not build it. */}
            <Text size="xs" c="dimmed">
                {AGG_HELP[agg]}
            </Text>
        </Stack>
    );

    return (
        <PaginatedTableCard
            siteId={siteId}
            interval={interval}
            // THE SAMPLE SIZE TRAVELS WITH THE STATISTIC. A p99 over three events is
            // noise wearing the costume of precision, and the number alone cannot tell
            // you which it is — so Count is always the third column here.
            title="Custom events"
            columnHeaders={
                isValueStat
                    ? ["Event", AGG_LABELS[agg], "Count"]
                    : ["Event", "Count"]
            }
            dataFetcher={useFetcher<typeof loader>()}
            filters={filters}
            extraParams={{ agg }}
            headerAction={switcher}
            valueFormatter={isValueStat ? formatStat : undefined}
            emptyMessage={
                isValueStat
                    ? "No events in this range carried a numeric value, so there is nothing to summarise. Send one with the tracker's value argument to see it here."
                    : "No events recorded in this range."
            }
            loaderUrl="/resources/events"
            onClick={(eventName) => onFilterChange({ ...filters, eventName })}
            timezone={timezone}
        />
    );
};
