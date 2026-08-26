import { useState } from "react";
import {
    ActionIcon,
    Divider,
    Group,
    Popover,
    SegmentedControl,
    Stack,
    Text,
} from "@mantine/core";
import { Info } from "lucide-react";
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
    count: "How many times each event happened. The only option that ignores the event's value, so it works even when no value was sent.",
    sum: "Every event value added together — e.g. total seconds listened.",
    avg: "The mean event value. One extreme value drags it, so compare it against p50 before trusting it.",
    p50: "The median: half of events were at or below this value. The typical case.",
    p90: "90% of events were at or below this value. This is where the slow tail begins.",
    p99: "99% of events were at or below this value — the worst 1% are above it. What your unhappiest users experience.",
};

/**
 * Appended to every value statistic's help, not repeated inside each string.
 *
 * It is the same caveat for all five, and it is not a footnote: events sent
 * without a value are stored as 0 and excluded, so these five are computed over a
 * different set of rows than Count is. Someone comparing "Count 10,000" against
 * "p90 over 12 events" needs to know why the sample sizes disagree.
 */
const VALUE_STAT_CAVEAT =
    " Only counts events that carried a numeric value.";

function helpFor(agg: EventAggregate): string {
    return agg === "count"
        ? AGG_HELP[agg]
        : AGG_HELP[agg] + VALUE_STAT_CAVEAT;
}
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


/**
 * Tap-or-click explainer for all six statistics.
 *
 * A POPOVER, NOT A TOOLTIP. Tooltips only appear on hover, so on a phone or tablet
 * the explanation simply does not exist -- and "what does p90 mean" is exactly the
 * question a touch user has. A button with a popover works for pointer, keyboard
 * and touch alike.
 *
 * It explains all six together rather than only the selected one, because the
 * useful act is comparing them: the reason to look at p90 is that it differs from
 * p50, and you cannot learn that one definition at a time.
 */
function MeasurementGuide() {
    const rows: Array<[string, string]> = [
        ["Count", "How many times the event happened."],
        ["Sum", "All the event's values added together, e.g. total seconds listened."],
        ["Avg", "The mean value. A single extreme value drags it, so compare it with p50."],
        ["p50", "The median. Half of events were at or below this — the typical case."],
        ["p90", "90% were at or below this. Where the slow tail begins."],
        ["p99", "99% were at or below this. What your unhappiest 1% experience."],
    ];

    return (
        <Popover width={330} position="bottom-start" withArrow shadow="md" trapFocus>
            <Popover.Target>
                <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="sm"
                    radius="xl"
                    aria-label="What these measurements mean"
                >
                    <Info size={15} aria-hidden="true" />
                </ActionIcon>
            </Popover.Target>

            <Popover.Dropdown>
                <Stack gap="xs">
                    <Text size="xs" fw={600} tt="uppercase" c="dimmed">
                        What these mean
                    </Text>

                    {rows.map(([label, meaning]) => (
                        <Group
                            key={label}
                            gap="xs"
                            align="flex-start"
                            wrap="nowrap"
                        >
                            <Text
                                size="sm"
                                fw={600}
                                ff="monospace"
                                w={38}
                                style={{ flexShrink: 0 }}
                            >
                                {label}
                            </Text>
                            <Text size="xs" c="dimmed">
                                {meaning}
                            </Text>
                        </Group>
                    ))}

                    <Divider my={2} />

                    {/* The one caveat that applies to five of the six, stated once.
                        Without it, a reader cannot explain why an event showing
                        10,000 occurrences has a p90 drawn from twelve samples. */}
                    <Text size="xs" c="dimmed">
                        Count includes every occurrence. The other five read the
                        numeric value sent with the event, and ignore events sent
                        without one — so their sample size can be much smaller.
                    </Text>
                </Stack>
            </Popover.Dropdown>
        </Popover>
    );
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
                // Hugs its options instead of spanning the card. The parent is a
                // flex column, whose default `align: stretch` made the control span
                // the full width -- so six short labels were spread across ~900px
                // and stopped reading as one compact group of choices.
                style={{ alignSelf: "flex-start" }}
            />
            {/* The help line is sized and coloured to sit under the control without
                competing with it, but it is not optional: "p90" is jargon, and a
                dashboard is read by people who did not build it. */}
            <Text size="xs" c="dimmed">
                {helpFor(agg)}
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
            titleAction={<MeasurementGuide />}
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
