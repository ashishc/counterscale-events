// @vitest-environment jsdom

import { ReactNode } from "react";
import { describe, test, expect, beforeEach, vi, afterEach } from "vitest";
import { render, waitFor, screen } from "@testing-library/react";
import { loader, TimeSeriesCard } from "../resources.timeseries";
import * as RemixReact from "react-router";
import "vitest-dom/extend-expect";
import { getDefaultContext } from "./testutils";

vi.mock("~/lib/auth", () => ({
    requireAuth: vi.fn(),
}));

// Mock the useFetcher hook
vi.mock("react-router", async () => {
    const actual = await vi.importActual("react-router");
    return {
        ...actual,
        useFetcher: vi.fn(),
    };
});

describe("resources.timeseries loader", () => {
    const { context } = getDefaultContext();

    beforeEach(() => {
        vi.spyOn(
            context.analyticsEngine,
            "getViewsGroupedByInterval",
        ).mockResolvedValue([
            ["2024-01-15T00:00:00Z", { views: 100, visitors: 0, bounces: 0 }],
            ["2024-01-16T00:00:00Z", { views: 200, visitors: 0, bounces: 0 }],
        ]);

        // mock out responsive container to just return a standard div, otherwise
        // recharts doesnt render underneath
        vi.mock("recharts", async () => {
            const OriginalModule = await vi.importActual("recharts");
            return {
                ...OriginalModule,
                ResponsiveContainer: ({
                    children,
                }: {
                    children: ReactNode;
                }) => <div>{children}</div>,
            };
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test("processes data correctly", async () => {
        const request = new Request(
            "http://test.com?interval=7d&site=test-site&timezone=UTC",
        );
        // @ts-expect-error we don't need to provide all the properties of the context object
        const result = await loader({
            context,
            request,
        });

        const data = await result;
        expect(data.chartData).toEqual([
            {
                date: "2024-01-15T00:00:00Z",
                views: 100,
                visitors: 0,
                bounceRate: 0,
            },
            {
                date: "2024-01-16T00:00:00Z",
                views: 200,
                visitors: 0,
                bounceRate: 0,
            },
        ]);
        expect(data.intervalType).toBe("DAY");
        // 7 days defaults to daily buckets (7 points)
        expect(data.bucketId).toBe("1d");

        expect(
            context.analyticsEngine.getViewsGroupedByInterval,
        ).toHaveBeenCalledWith(
            "test-site",
            "DAY",
            expect.any(Date),
            expect.any(Date),
            "UTC",
            {},
            1, // one DAY per bucket
        );
    });

    // Clicking an event in the Events card sets ?eventName=..., which scopes the
    // whole dashboard -- including this timeline -- to that event.
    test("passes an event scope through to the query and the chart", async () => {
        const request = new Request(
            "http://test.com?interval=7d&site=test-site&timezone=UTC&eventName=playback_started",
        );
        // @ts-expect-error we don't need to provide all the properties of the context object
        const data = await loader({ context, request });

        expect(data.eventName).toBe("playback_started");

        expect(
            context.analyticsEngine.getViewsGroupedByInterval,
        ).toHaveBeenCalledWith(
            "test-site",
            "DAY",
            expect.any(Date),
            expect.any(Date),
            "UTC",
            { eventName: "playback_started" },
            1,
        );
    });

    test("a one-day window gets sub-hour buckets", async () => {
        const request = new Request(
            "http://test.com?last=1&unit=d&site=test-site&timezone=UTC&eventName=playback_started",
        );
        // @ts-expect-error we don't need to provide all the properties of the context object
        const data = await loader({ context, request });

        // 24h at 30-minute buckets is 48 points -- the finest that stays legible
        expect(data.bucketId).toBe("30m");
        expect(data.intervalType).toBe("MINUTE");
    });

    describe("granularity", () => {
        // interval chosen per bucket so each combination is legal (a bucket as
        // wide as the range would be a single point, and is not offered)
        test.each([
            ["60m", "1m", "MINUTE", 1],
            ["60m", "5m", "MINUTE", 5],
            ["60m", "30m", "MINUTE", 30],
            ["6h", "1h", "HOUR", 1],
        ] as const)(
            "honors an explicit %s/%s bucket",
            async (interval, bucketId, unit, count) => {
                const request = new Request(
                    `http://test.com?interval=${interval}&site=test-site&timezone=UTC&bucket=${bucketId}`,
                );
                // @ts-expect-error partial context
                const data = await loader({ context, request });

                expect(data.bucketId).toBe(bucketId);
                expect(data.intervalType).toBe(unit);
                expect(
                    context.analyticsEngine.getViewsGroupedByInterval,
                ).toHaveBeenCalledWith(
                    "test-site",
                    unit,
                    expect.any(Date),
                    expect.any(Date),
                    "UTC",
                    {},
                    count,
                );
            },
        );

        test("defaults the 60-minute range to 1-minute buckets", async () => {
            const request = new Request(
                "http://test.com?interval=60m&site=test-site&timezone=UTC",
            );
            // @ts-expect-error partial context
            const data = await loader({ context, request });

            expect(data.bucketId).toBe("1m");
            expect(data.bucketCaption).toBe("per minute");
        });

        test("clamps a bucket that would produce too many points", async () => {
            // 1-minute buckets over 90 days would be ~129,600 points
            const request = new Request(
                "http://test.com?interval=90d&site=test-site&timezone=UTC&bucket=1m",
            );
            // @ts-expect-error partial context
            const data = await loader({ context, request });

            expect(data.bucketId).toBe("1d");
        });

        test("a custom range drives the charted window", async () => {
            const request = new Request(
                "http://test.com?site=test-site&timezone=UTC&interval=7d" +
                    "&from=03%2007%202026%2009%3A00&to=03%2007%202026%2010%3A00",
            );
            // @ts-expect-error partial context
            const data = await loader({ context, request });

            expect(data.timeframeMode).toBe("absolute");
            expect(data.windowMinutes).toBe(60);
            // a 60-minute custom window gets minute-level buckets, not the 7d default
            expect(data.intervalType).toBe("MINUTE");
            expect(data.timeframeError).toBeUndefined();

            const call = (
                context.analyticsEngine.getViewsGroupedByInterval as any
            ).mock.calls.at(-1);
            expect(new Date(call[2]).getHours()).toBe(9);
            expect(new Date(call[3]).getHours()).toBe(10);
        });

        test("an invalid custom range falls back and says why", async () => {
            const request = new Request(
                "http://test.com?site=test-site&timezone=UTC&interval=7d&from=nope&to=also-nope",
            );
            // @ts-expect-error partial context
            const data = await loader({ context, request });

            expect(data.timeframeMode).toBe("relative");
            expect(data.timeframeError).toMatch(/DD MM YYYY HH:MM/);
            // and the duration's own default bucket is used
            expect(data.bucketId).toBe("1d");
        });

        test("a custom range respects an explicit bucket", async () => {
            const request = new Request(
                "http://test.com?site=test-site&timezone=UTC&interval=7d" +
                    "&from=03%2007%202026%2009%3A00&to=03%2007%202026%2015%3A00&bucket=30m",
            );
            // @ts-expect-error partial context
            const data = await loader({ context, request });

            expect(data.bucketId).toBe("30m");
            expect(data.windowMinutes).toBe(360);
        });

        test("ignores an unknown bucket id", async () => {
            const request = new Request(
                "http://test.com?interval=60m&site=test-site&timezone=UTC&bucket=3fortnights",
            );
            // @ts-expect-error partial context
            const data = await loader({ context, request });

            expect(data.bucketId).toBe("1m");
        });
    });

    test("leaves eventName undefined when no event is selected", async () => {
        const request = new Request(
            "http://test.com?interval=7d&site=test-site&timezone=UTC",
        );
        // @ts-expect-error we don't need to provide all the properties of the context object
        const data = await loader({ context, request });

        expect(data.eventName).toBeUndefined();
    });
});

describe("TimeSeriesCard", () => {
    const mockFetcher = {
        submit: vi.fn(),
        data: {
            chartData: [
                { date: "2024-01-15T00:00:00Z", views: 100 },
                { date: "2024-01-16T00:00:00Z", views: 200 },
            ],
            intervalType: "DAY",
        },
    };

    beforeEach(() => {
        // Clear mock call counts before each test
        mockFetcher.submit.mockClear();

        // @ts-expect-error we don't need to provide all the properties of the mockFetcher
        vi.mocked(RemixReact.useFetcher).mockReturnValue(mockFetcher);

        // Mock ResizeObserver for recharts
        global.ResizeObserver = vi.fn().mockImplementation(() => ({
            observe: vi.fn(),
            unobserve: vi.fn(),
            disconnect: vi.fn(),
        }));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test("fetches data on mount", () => {
        const props = {
            siteId: "test-site",
            interval: "7d",
            filters: {},
            timezone: "UTC",
        };

        render(<TimeSeriesCard {...props} />);

        expect(mockFetcher.submit).toHaveBeenCalledWith(
            {
                site: "test-site",
                interval: "7d",
                timezone: "UTC",
            },
            {
                method: "get",
                action: "/resources/timeseries",
            },
        );
    });

    test("renders TimeSeriesChart when data is available", async () => {
        const props = {
            siteId: "test-site",
            interval: "7d",
            filters: {},
            timezone: "UTC",
        };

        render(<TimeSeriesCard {...props} />);

        // Wait for the chart to be rendered
        await waitFor(() => screen.getAllByText("Mon, Jan 15").length > 0);
    });

    test("refetches when props change", () => {
        expect(mockFetcher.submit).toHaveBeenCalledTimes(0);

        const props = {
            siteId: "test-site",
            interval: "7d",
            filters: {},
            timezone: "UTC",
        };

        const { rerender } = render(<TimeSeriesCard {...props} />);

        // Change interval
        rerender(<TimeSeriesCard {...props} interval="1d" />);

        expect(mockFetcher.submit).toHaveBeenCalledTimes(2);
        expect(mockFetcher.submit).toHaveBeenLastCalledWith(
            {
                site: "test-site",
                interval: "1d",
                timezone: "UTC",
            },
            {
                method: "get",
                action: "/resources/timeseries",
            },
        );
    });
});
