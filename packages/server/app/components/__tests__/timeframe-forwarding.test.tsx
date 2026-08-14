// @vitest-environment jsdom
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import * as RemixReact from "react-router";

import PaginatedTableCard from "../PaginatedTableCard";
import { StatsCard } from "~/routes/resources.stats";
import {
    TimeframeParamsProvider,
    timeframeParamsFor,
} from "~/lib/timeframe-context";

vi.mock("react-router", async () => {
    const actual = await vi.importActual("react-router");
    return { ...actual, useFetcher: vi.fn() };
});

/**
 * Regression: each card builds its own fetcher params, so a card that does not
 * forward the timeframe params silently queries the DEFAULT window. That is how
 * an absolute range once applied to the chart alone while every table and the
 * stat tiles kept showing the last 7 days.
 */
describe("timeframe forwarding", () => {
    const submit = vi.fn();

    beforeEach(() => {
        submit.mockClear();
        // @ts-expect-error partial fetcher
        vi.mocked(RemixReact.useFetcher).mockReturnValue({
            submit,
            data: undefined,
            state: "idle",
        });
        global.ResizeObserver = vi.fn().mockImplementation(() => ({
            observe: vi.fn(),
            unobserve: vi.fn(),
            disconnect: vi.fn(),
        }));
    });

    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
    });

    const absolute = {
        mode: "absolute" as const,
        from: "01 07 2026 08:30",
        to: "02 07 2026 09:45",
    };

    test("timeframeParamsFor publishes absolute stamps", () => {
        expect(timeframeParamsFor(absolute)).toEqual({
            from: "01 07 2026 08:30",
            to: "02 07 2026 09:45",
        });
    });

    test("timeframeParamsFor publishes a relative window", () => {
        expect(
            timeframeParamsFor({
                mode: "relative",
                last: { amount: 45, unit: "m" },
            }),
        ).toEqual({ last: "45", unit: "m" });
    });

    test("a breakdown table forwards the absolute window", () => {
        render(
            <TimeframeParamsProvider value={timeframeParamsFor(absolute)}>
                <PaginatedTableCard
                    siteId="example.com"
                    interval="7d"
                    dataFetcher={RemixReact.useFetcher()}
                    columnHeaders={["Path", "Visitors"]}
                    loaderUrl="/resources/paths"
                    timezone="UTC"
                />
            </TimeframeParamsProvider>,
        );

        expect(submit).toHaveBeenCalled();
        const params = submit.mock.calls.at(-1)![0];
        expect(params.from).toBe("01 07 2026 08:30");
        expect(params.to).toBe("02 07 2026 09:45");
    });

    test("the stat tiles forward the absolute window", () => {
        render(
            <TimeframeParamsProvider value={timeframeParamsFor(absolute)}>
                <StatsCard
                    siteId="example.com"
                    interval="7d"
                    filters={{}}
                    timezone="UTC"
                />
            </TimeframeParamsProvider>,
        );

        const params = submit.mock.calls.at(-1)![0];
        expect(params.from).toBe("01 07 2026 08:30");
        expect(params.to).toBe("02 07 2026 09:45");
    });

    test("a relative window reaches the cards too", () => {
        render(
            <TimeframeParamsProvider
                value={timeframeParamsFor({
                    mode: "relative",
                    last: { amount: 3, unit: "h" },
                })}
            >
                <PaginatedTableCard
                    siteId="example.com"
                    interval="7d"
                    dataFetcher={RemixReact.useFetcher()}
                    columnHeaders={["Path", "Visitors"]}
                    loaderUrl="/resources/paths"
                    timezone="UTC"
                />
            </TimeframeParamsProvider>,
        );

        const params = submit.mock.calls.at(-1)![0];
        expect(params.last).toBe("3");
        expect(params.unit).toBe("h");
        expect(params.from).toBeUndefined();
    });

    test("filters still ride along with the timeframe", () => {
        render(
            <TimeframeParamsProvider value={timeframeParamsFor(absolute)}>
                <PaginatedTableCard
                    siteId="example.com"
                    interval="7d"
                    dataFetcher={RemixReact.useFetcher()}
                    columnHeaders={["Path", "Visitors"]}
                    loaderUrl="/resources/paths"
                    filters={{ eventName: "playback_started" }}
                    timezone="UTC"
                />
            </TimeframeParamsProvider>,
        );

        const params = submit.mock.calls.at(-1)![0];
        expect(params.from).toBe("01 07 2026 08:30");
        expect(params.eventName).toBe("playback_started");
    });
});
