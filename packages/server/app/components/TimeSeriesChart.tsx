import {
    Line,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    ComposedChart,
} from "recharts";

import { useMemo } from "react";

import { Card } from "./ui/card";
import { useTheme } from "./ThemeToggle";
import { CHART_COLORS } from "~/lib/theme";

interface TimeSeriesChartProps {
    data: Array<{
        date: string;
        views: number;
        visitors: number;
        bounceRate: number;
    }>;
    intervalType?: string;
    /**
     * When set, the dashboard is scoped to a single custom event and the chart
     * plots just that event's count over time.
     *
     * This is not cosmetic: event rows are written with newVisitor = 0 and
     * bounce = 0, so "visitors" and "bounce rate" are structurally always zero
     * under an event scope. Plotting them would draw two flat lines along the
     * axis that look like real measurements of zero. Dropping them also removes
     * the second (hidden) y-axis, so this view has a single scale.
     */
    eventName?: string;
    /** e.g. "per 5 minutes" -- names the bucket size in the caption */
    bucketCaption?: string;
}

/**
 * The plot bleeds to the card edges via negative margins applied to the plot
 * wrapper only (see PLOT_BLEED). Header rows therefore need no compensation --
 * they sit in normal card padding. Previously the bleed lived on the card's
 * wrapper, which dragged these text rows outside the card and clipped them.
 */
const HEADER_INSET = "px-2";

/** Negative margins that let the plot reach the card edges. */
const PLOT_BLEED = "-mx-10 -mb-4 sm:-mx-6 sm:-mb-2";

const TWO_DIGIT = (n: number) => String(n).padStart(2, "0");

/** Formats an instant as `DD MM YYYY HH:MM` in local time. */
export function formatWindowStamp(date: Date): string {
    return (
        `${TWO_DIGIT(date.getDate())} ${TWO_DIGIT(date.getMonth() + 1)} ` +
        `${date.getFullYear()} ${TWO_DIGIT(date.getHours())}:${TWO_DIGIT(date.getMinutes())}`
    );
}

/** Human duration between two instants, e.g. "1 hour", "6 hours", "7 days". */
export function formatDuration(from: Date, to: Date): string {
    const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000));

    const plural = (n: number, unit: string) =>
        `${n} ${unit}${n === 1 ? "" : "s"}`;

    if (minutes < 60) return plural(minutes, "minute");
    if (minutes < 60 * 24) {
        const hours = Math.round(minutes / 60);
        return plural(hours, "hour");
    }
    const days = Math.round(minutes / (60 * 24));
    return plural(days, "day");
}

function dateStringToLocalDateObj(dateString: string): Date {
    const date = new Date(dateString);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date;
}

/** A color swatch beside a label -- identity is never carried by the text color. */
function TooltipRow({
    color,
    children,
}: {
    color: string;
    children: React.ReactNode;
}) {
    return (
        <div className="flex items-center gap-2">
            <span
                aria-hidden="true"
                className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: color }}
            />
            <span className="tabular-nums">{children}</span>
        </div>
    );
}

function CustomTooltip(props: any) {
    const { active, payload, label, colors, eventName } = props;

    const date = dateStringToLocalDateObj(label);

    const formattedDate = date.toLocaleString("en-us", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        timeZoneName: "short",
    });
    if (active && payload && payload.length) {
        return (
            <Card className="p-2 shadow-lg leading-normal bg-card">
                <div className="font-semibold mb-1">{formattedDate}</div>
                {eventName ? (
                    <TooltipRow color={colors.views}>
                        {`${payload[0].value} ${eventName}`}
                    </TooltipRow>
                ) : (
                    <>
                        <TooltipRow color={colors.visitors}>
                            {`${payload[1].value} visitors`}
                        </TooltipRow>
                        <TooltipRow color={colors.views}>
                            {`${payload[0].value} views`}
                        </TooltipRow>
                        <TooltipRow color={colors.bounceRate}>
                            {`${payload[2].value}% bounce rate`}
                        </TooltipRow>
                    </>
                )}
            </Card>
        );
    } else {
        return null;
    }
}

/**
 * Legend for the three series. The data-viz rules require a legend whenever
 * there are >= 2 series, so identity never rests on color alone -- this chart
 * previously had none, leaving the tooltip as the only way to tell the two
 * (near-identical orange) areas apart.
 */
function ChartLegend({
    colors,
}: {
    colors: (typeof CHART_COLORS)[keyof typeof CHART_COLORS];
}) {
    const items = [
        { label: "Visitors", color: colors.visitors },
        { label: "Views", color: colors.views },
        { label: "Bounce rate", color: colors.bounceRate },
    ];

    return (
        <ul
            className={`flex flex-wrap gap-x-4 gap-y-1 justify-end text-sm text-muted-foreground ${HEADER_INSET}`}
        >
            {items.map((item) => (
                <li key={item.label} className="flex items-center gap-1.5">
                    <span
                        aria-hidden="true"
                        className="inline-block w-2.5 h-2.5 rounded-sm"
                        style={{ backgroundColor: item.color }}
                    />
                    {item.label}
                </li>
            ))}
        </ul>
    );
}

export default function TimeSeriesChart({
    data,
    intervalType,
    eventName,
    bucketCaption,
}: TimeSeriesChartProps) {
    const colors = CHART_COLORS[useTheme()];

    // Whether the window crosses a date boundary decides how much a tick has to
    // say. Within one day a clock time is unambiguous; across days it is not.
    const spansMultipleDays = useMemo(() => {
        if (data.length === 0) return false;
        const first = dateStringToLocalDateObj(data[0].date);
        const last = dateStringToLocalDateObj(data[data.length - 1].date);
        return first.toDateString() !== last.toDateString();
    }, [data]);

    function xAxisDateFormatter(date: string): string {
        const dateObj = dateStringToLocalDateObj(date);

        switch (intervalType) {
            case "DAY":
                return dateObj.toLocaleDateString("en-us", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                });
            case "HOUR":
            case "MINUTE": {
                const time = `${TWO_DIGIT(dateObj.getHours())}:${TWO_DIGIT(
                    dateObj.getMinutes(),
                )}`;
                // A bare clock time is ambiguous once the window crosses midnight,
                // so prefix the day only when it actually does.
                return spansMultipleDays
                    ? `${TWO_DIGIT(dateObj.getDate())}/${TWO_DIGIT(
                          dateObj.getMonth() + 1,
                      )} ${time}`
                    : time;
            }
            default:
                throw new Error("Invalid interval type");
        }
    }

    const yAxisCountTicks = useMemo(() => {
        const MAX_TICKS_TO_SHOW = 4;

        // get the max integer value of data views
        const maxViews = Math.max(...data.map((item) => item.views));

        // determine the magnitude of maxViews to set rounding
        const magnitude = Math.floor(Math.log10(maxViews));
        const roundTo = Math.pow(10, Math.max(0, magnitude - 1));

        const numTicks = Math.min(MAX_TICKS_TO_SHOW, maxViews);
        const ticks = [];

        // calculate increment and round it up to the nearest roundTo
        let increment = Math.floor(maxViews / numTicks);
        increment = Math.ceil(increment / roundTo) * roundTo;

        // skip 0 and go 1 further
        for (let i = 1; i <= numTicks + 1; i++) {
            const tick = i * increment;

            ticks.push(tick);
        }

        return ticks;
    }, [data]);

    // omit first and last
    const xAxisTicks = useMemo(
        () => data.slice(1, -1).map((entry) => entry.date),
        [data],
    );

    // chart doesn't really work no data points, so just bail out
    if (data.length === 0) {
        return null;
    }


    return (
        <div className="flex flex-col h-full">
            {/* One series needs no legend box -- the caption names it. */}
            {eventName ? (
                <div className={`text-sm text-muted-foreground truncate ${HEADER_INSET}`}>
                    <span
                        aria-hidden="true"
                        className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5 align-[-1px]"
                        style={{ backgroundColor: colors.views }}
                    />
                    <span className="font-medium text-foreground">
                        {eventName}
                    </span>{" "}
                    {bucketCaption ?? ""}
                </div>
            ) : (
                <ChartLegend colors={colors} />
            )}
            <div className={`flex-1 min-h-0 ${PLOT_BLEED}`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={100}>
            <ComposedChart
                width={500}
                height={400}
                data={data}
                margin={{
                    top: 10,
                    right: 30,
                    left: 0,
                    bottom: 0,
                }}
            >
                {/* recessive hairline grid: visible enough to read values against,
                    never competing with the marks */}
                <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={colors.grid}
                    vertical={false}
                />
                <XAxis
                    dataKey="date"
                    // tickLine={false}
                    tickMargin={8}
                    ticks={xAxisTicks}
                    tickFormatter={xAxisDateFormatter}
                    stroke={colors.grid}
                    tick={{ fill: colors.axis, fontSize: 14 }}
                />

                {/* manually setting maxViews vs using recharts "dataMax" key cause it doesnt seem to work */}
                <YAxis
                    yAxisId="count"
                    dataKey="views"
                    domain={[0, Math.max(...yAxisCountTicks)]} // set max Y value a little higher than what was recorded
                    tickLine={false}
                    tickMargin={5}
                    ticks={yAxisCountTicks}
                    stroke={colors.grid}
                    tick={{ fill: colors.axis, fontSize: 14 }}
                />
                {/* the bounce-rate axis is a second y-scale, so it only exists
                    when the bounce series is actually plotted */}
                {!eventName && (
                    <YAxis
                        yAxisId="bounceRate"
                        dataKey="bounceRate"
                        domain={[0, 120]}
                        hide={true}
                    />
                )}

                <Tooltip
                    content={
                        <CustomTooltip colors={colors} eventName={eventName} />
                    }
                    cursor={{ stroke: colors.axis, strokeWidth: 1 }}
                />

                {/* NOTE: series colors come from app/lib/theme.ts, which is
                    validated per mode. Views and visitors were previously two
                    near-identical oranges sharing one stroke, so the two areas
                    were effectively indistinguishable. */}
                <Area
                    yAxisId="count"
                    dataKey="views"
                    stroke={colors.views}
                    strokeWidth="2"
                    fill={colors.views}
                    fillOpacity={0.25}
                />
                {/* Under an event scope, visitors and bounce rate are always
                    zero by construction -- see the eventName prop docs. */}
                {!eventName && (
                    <Area
                        yAxisId="count"
                        dataKey="visitors"
                        stroke={colors.visitors}
                        strokeWidth="2"
                        fill={colors.visitors}
                        fillOpacity={0.35}
                    />
                )}
                {!eventName && (
                    <Line
                        yAxisId="bounceRate"
                        dataKey="bounceRate"
                        stroke={colors.bounceRate}
                        strokeWidth="2"
                        dot={false}
                    />
                )}
            </ComposedChart>
        </ResponsiveContainer>
            </div>
        </div>
    );
}
