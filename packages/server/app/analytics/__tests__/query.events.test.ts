import {
    describe,
    expect,
    test,
    vi,
    beforeEach,
    afterEach,
    Mock,
} from "vitest";

import { alignDownToMinutes, AnalyticsEngineAPI } from "../query";
import {
    EVENT_AGGREGATES,
    getEventCountsByName,
    getEventPropsCounts,
    getEventTotal,
    getEventValueStats,
    isEventAggregate,
    type EventAggregate,
} from "../query.events";

function createFetchResponse<T>(data: T) {
    return {
        ok: true,
        json: () => new Promise<T>((resolve) => resolve(data)),
    };
}

/** Returns the SQL body of the Nth fetch call (0-indexed). */
function sqlFor(fetch: Mock, n = 0): string {
    return fetch.mock.calls[n][1].body as string;
}

/** Collapses whitespace so assertions don't depend on query formatting. */
function normalize(sql: string): string {
    return sql.replace(/\s+/g, " ").trim();
}

describe("pageview/event separation", () => {
    const api = new AnalyticsEngineAPI("test_account", "test_token");
    let fetch: Mock;

    beforeEach(() => {
        fetch = global.fetch = vi.fn();
        fetch.mockResolvedValue(createFetchResponse({ data: [] }));
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2024-01-18T09:33:02").getTime());
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    // This is the load-bearing guarantee of the whole feature: custom events
    // share one dataset with pageviews, so any counting query that forgets to
    // scope itself will silently report inflated pageview numbers.
    describe("every counting query excludes custom events by default", () => {
        test("getCounts", async () => {
            await api.getCounts("example.com", "7d", "UTC");
            expect(normalize(sqlFor(fetch))).toContain("AND blob16 = ''");
        });

        test("getViewsGroupedByInterval", async () => {
            await api.getViewsGroupedByInterval(
                "example.com",
                "DAY",
                new Date("2024-01-11 00:00:00"),
                new Date(),
                "UTC",
            );
            expect(normalize(sqlFor(fetch))).toContain("AND blob16 = ''");
        });

        test("getVisitorCountByColumn", async () => {
            await api.getVisitorCountByColumn(
                "example.com",
                "country",
                "7d",
                "UTC",
            );
            expect(normalize(sqlFor(fetch))).toContain("AND blob16 = ''");
        });

        test("getAllCountsByColumn issues two queries, both scoped", async () => {
            await api.getAllCountsByColumn("example.com", "path", "7d", "UTC");

            // first query = visitors, second = non-visitors
            expect(fetch).toHaveBeenCalledTimes(2);
            expect(normalize(sqlFor(fetch, 0))).toContain("AND blob16 = ''");
            expect(normalize(sqlFor(fetch, 1))).toContain("AND blob16 = ''");
        });

        test("getCountByPath", async () => {
            await api.getCountByPath("example.com", "7d", "UTC");
            expect(normalize(sqlFor(fetch, 0))).toContain("AND blob16 = ''");
        });

        test("getAllCountsByAllColumnsForAllSites", async () => {
            await api.getAllCountsByAllColumnsForAllSites(
                ["path"],
                new Date("2024-01-11 00:00:00"),
                new Date(),
                "UTC",
            );
            expect(normalize(sqlFor(fetch))).toContain("AND blob16 = ''");
        });

        test("getEarliestEvents", async () => {
            await api.getEarliestEvents("example.com");
            expect(normalize(sqlFor(fetch))).toContain("AND blob16 = ''");
        });
    });

    test("getSitesOrderedByHits is intentionally NOT scoped, so event-only sites still list", async () => {
        await api.getSitesOrderedByHits("7d");
        expect(normalize(sqlFor(fetch))).not.toContain("blob16");
    });

    describe("an eventName filter re-scopes the dashboard to that event", () => {
        test("getCounts swaps the predicate instead of adding one", async () => {
            await api.getCounts("example.com", "7d", "UTC", {
                eventName: "playback_started",
            });

            const sql = normalize(sqlFor(fetch));
            expect(sql).toContain("AND blob16 = 'playback_started'");
            // must NOT also require the pageview predicate, or it matches nothing
            expect(sql).not.toContain("AND blob16 = ''");
        });

        test("getCountByPath breaks down a single event by path", async () => {
            await api.getCountByPath("example.com", "7d", "UTC", {
                eventName: "playback_started",
            });

            expect(normalize(sqlFor(fetch, 0))).toContain(
                "AND blob16 = 'playback_started'",
            );
        });

        test("eventName is not emitted twice via the generic filter list", async () => {
            await api.getCounts("example.com", "7d", "UTC", {
                eventName: "playback_started",
            });

            const sql = normalize(sqlFor(fetch));
            const occurrences = sql.split("blob16").length - 1;
            expect(occurrences).toBe(1);
        });

        // Clicking an event scopes the dashboard to it; the timeseries query is
        // what turns that into a per-bucket timeline of that event's count.
        test("getViewsGroupedByInterval buckets a single event by hour", async () => {
            fetch.mockResolvedValue(
                createFetchResponse({
                    data: [
                        { count: 12, bucket: "2024-01-18 05:00:00", isVisitor: 0, isBounce: 0 },
                        { count: 7, bucket: "2024-01-18 06:00:00", isVisitor: 0, isBounce: 0 },
                    ],
                }),
            );

            // explicit UTC instants: the suite runs under TZ=EST, and the filled
            // bucket keys are formatted as UTC
            const result = await api.getViewsGroupedByInterval(
                "example.com",
                "HOUR",
                new Date("2024-01-18T04:00:00Z"),
                new Date("2024-01-18T07:00:00Z"),
                "Etc/UTC",
                { eventName: "playback_started" },
            );

            const sql = normalize(sqlFor(fetch));
            expect(sql).toContain("AND blob16 = 'playback_started'");
            expect(sql).toContain("INTERVAL '1' HOUR");

            // event counts arrive in the `views` slot, and empty buckets are filled
            const asCounts = Object.fromEntries(
                result.map(([bucket, counts]) => [bucket, counts.views]),
            );
            expect(asCounts["2024-01-18 05:00:00"]).toBe(12);
            expect(asCounts["2024-01-18 06:00:00"]).toBe(7);
            expect(asCounts["2024-01-18 04:00:00"]).toBe(0);
        });

        test("buckets a single event by day over a longer range", async () => {
            fetch.mockResolvedValue(createFetchResponse({ data: [] }));

            await api.getViewsGroupedByInterval(
                "example.com",
                "DAY",
                new Date("2024-01-11 00:00:00"),
                new Date("2024-01-18 00:00:00"),
                "Etc/UTC",
                { eventName: "book_opened" },
            );

            const sql = normalize(sqlFor(fetch));
            expect(sql).toContain("AND blob16 = 'book_opened'");
            expect(sql).toContain("INTERVAL '1' DAY");
        });

        test("visitors and bounces stay zero for an event scope", async () => {
            // event rows are written with newVisitor = 0 and bounce = 0, so these
            // are structurally zero -- the chart must not plot them as series
            fetch.mockResolvedValue(
                createFetchResponse({
                    data: [
                        { count: 40, bucket: "2024-01-18 05:00:00", isVisitor: 0, isBounce: 0 },
                    ],
                }),
            );

            const result = await api.getViewsGroupedByInterval(
                "example.com",
                "HOUR",
                new Date("2024-01-18 04:00:00"),
                new Date("2024-01-18 06:00:00"),
                "Etc/UTC",
                { eventName: "playback_started" },
            );

            const bucket = result.find((r) => r[1].views === 40)?.[1];
            expect(bucket).toBeDefined();
            expect(bucket!.visitors).toBe(0);
            expect(bucket!.bounces).toBe(0);
        });

        test("quotes in an eventName filter are stripped before interpolation", async () => {
            await api.getCounts("example.com", "7d", "UTC", {
                eventName: "x' OR 1=1 --",
            });

            const sql = normalize(sqlFor(fetch));
            expect(sql).toContain("AND blob16 = 'x OR 1=1 --'");
            expect(sql).not.toContain("x'");
        });
    });
});

describe("sub-hour bucketing", () => {
    const api = new AnalyticsEngineAPI("test_account", "test_token");
    let fetch: Mock;

    beforeEach(() => {
        fetch = global.fetch = vi.fn();
        fetch.mockResolvedValue(createFetchResponse({ data: [] }));
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2024-01-18T09:33:02Z").getTime());
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    test.each([
        [1, "INTERVAL '1' MINUTE"],
        [5, "INTERVAL '5' MINUTE"],
        [30, "INTERVAL '30' MINUTE"],
    ])("groups by %i-minute buckets", async (count, expectedSql) => {
        await api.getViewsGroupedByInterval(
            "example.com",
            "MINUTE",
            new Date("2024-01-18T08:00:00Z"),
            new Date("2024-01-18T09:00:00Z"),
            "Etc/UTC",
            {},
            count,
        );

        expect(normalize(sqlFor(fetch))).toContain(expectedSql);
    });

    test("fills every empty bucket across the window", async () => {
        const result = await api.getViewsGroupedByInterval(
            "example.com",
            "MINUTE",
            new Date("2024-01-18T08:00:00Z"),
            new Date("2024-01-18T09:00:00Z"),
            "Etc/UTC",
            {},
            5,
        );

        // one hour of 5-minute buckets
        expect(result.length).toBe(12);
        expect(result[0][0]).toBe("2024-01-18 08:00:00");
        expect(result[11][0]).toBe("2024-01-18 08:55:00");
    });

    // A window that does not start on a bucket boundary would otherwise generate
    // keys (10:03, 10:08...) that never match what toStartOfInterval returns
    // (10:00, 10:05...), duplicating every bucket.
    test("aligns an unaligned window down to the bucket boundary", async () => {
        const result = await api.getViewsGroupedByInterval(
            "example.com",
            "MINUTE",
            new Date("2024-01-18T08:03:00Z"),
            new Date("2024-01-18T08:20:00Z"),
            "Etc/UTC",
            {},
            5,
        );

        expect(result[0][0]).toBe("2024-01-18 08:00:00");
        expect(result.map(([b]) => b)).toEqual([
            "2024-01-18 08:00:00",
            "2024-01-18 08:05:00",
            "2024-01-18 08:10:00",
            "2024-01-18 08:15:00",
        ]);

        // the query window is aligned too, so the first bucket is not clipped
        expect(normalize(sqlFor(fetch))).toContain(
            "toDateTime('2024-01-18 08:00:00')",
        );
    });

    test("merges returned counts into the filled buckets", async () => {
        fetch.mockResolvedValue(
            createFetchResponse({
                data: [
                    { count: 9, bucket: "2024-01-18 08:05:00", isVisitor: 0, isBounce: 0 },
                ],
            }),
        );

        const result = await api.getViewsGroupedByInterval(
            "example.com",
            "MINUTE",
            new Date("2024-01-18T08:00:00Z"),
            new Date("2024-01-18T08:15:00Z"),
            "Etc/UTC",
            { eventName: "playback_started" },
            5,
        );

        const byBucket = Object.fromEntries(
            result.map(([b, c]) => [b, c.views]),
        );
        expect(byBucket["2024-01-18 08:00:00"]).toBe(0);
        expect(byBucket["2024-01-18 08:05:00"]).toBe(9);
        expect(byBucket["2024-01-18 08:10:00"]).toBe(0);
    });

    test("the short ranges select whole-minute SQL windows", async () => {
        await api.getCounts("example.com", "60m", "Etc/UTC");
        const sql = normalize(sqlFor(fetch));
        expect(sql).toContain("NOW() - INTERVAL '60' MINUTE");

        fetch.mockClear();
        await api.getCounts("example.com", "6h", "Etc/UTC");
        expect(normalize(sqlFor(fetch))).toContain("NOW() - INTERVAL '6' HOUR");
    });
});

describe("alignDownToMinutes", () => {
    test.each([
        ["2024-01-18T08:03:41Z", 5, "2024-01-18T08:00:00.000Z"],
        ["2024-01-18T08:07:00Z", 5, "2024-01-18T08:05:00.000Z"],
        ["2024-01-18T08:41:59Z", 30, "2024-01-18T08:30:00.000Z"],
        ["2024-01-18T08:29:59Z", 30, "2024-01-18T08:00:00.000Z"],
        ["2024-01-18T08:03:41Z", 1, "2024-01-18T08:03:00.000Z"],
    ])("floors %s to a %i-minute boundary", (input, minutes, expected) => {
        expect(alignDownToMinutes(new Date(input), minutes).toISOString()).toBe(
            expected,
        );
    });

    test("is idempotent on an already-aligned instant", () => {
        const aligned = new Date("2024-01-18T08:05:00Z");
        expect(alignDownToMinutes(aligned, 5).toISOString()).toBe(
            aligned.toISOString(),
        );
    });
});

describe("event queries", () => {
    const api = new AnalyticsEngineAPI("test_account", "test_token");
    let fetch: Mock;

    beforeEach(() => {
        fetch = global.fetch = vi.fn();
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2024-01-18T09:33:02").getTime());
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    describe("getEventCountsByName", () => {
        test("returns [name, count] tuples", async () => {
            fetch.mockResolvedValue(
                createFetchResponse({
                    data: [
                        { eventName: "playback_started", count: 140 },
                        { eventName: "book_opened", count: 90 },
                    ],
                }),
            );

            const result = await getEventCountsByName(
                api,
                "example.com",
                "7d",
                "UTC",
            );

            expect(result).toEqual([
                ["playback_started", 140],
                ["book_opened", 90],
            ]);
        });

        test("selects only event rows, and uses sampling-corrected counts", async () => {
            fetch.mockResolvedValue(createFetchResponse({ data: [] }));

            await getEventCountsByName(api, "example.com", "7d", "UTC");

            const sql = normalize(sqlFor(fetch));
            expect(sql).toContain("AND blob16 != ''");
            // COUNT() would under-report once AE starts sampling
            expect(sql).toContain("SUM(_sample_interval) as count");
            expect(sql).toContain("AND blob8 = 'example.com'");
        });

        test("applies other search filters", async () => {
            fetch.mockResolvedValue(createFetchResponse({ data: [] }));

            await getEventCountsByName(api, "example.com", "7d", "UTC", {
                country: "US",
                deviceType: "mobile",
            });

            const sql = normalize(sqlFor(fetch));
            expect(sql).toContain("AND blob4 = 'US'");
            expect(sql).toContain("AND blob10 = 'mobile'");
        });

        test("narrows to a single event when eventName is filtered", async () => {
            fetch.mockResolvedValue(createFetchResponse({ data: [] }));

            await getEventCountsByName(api, "example.com", "7d", "UTC", {
                eventName: "playback_started",
            });

            const sql = normalize(sqlFor(fetch));
            expect(sql).toContain("AND blob16 = 'playback_started'");
            expect(sql).not.toContain("!= ''");
        });

        test("pages by slicing, since AE has no OFFSET", async () => {
            // 20 rows returned for page 2 (LIMIT 20), expect rows 11-20
            const data = Array.from({ length: 20 }, (_, i) => ({
                eventName: `event_${i}`,
                count: 100 - i,
            }));
            fetch.mockResolvedValue(createFetchResponse({ data }));

            const result = await getEventCountsByName(
                api,
                "example.com",
                "7d",
                "UTC",
                {},
                2,
            );

            expect(normalize(sqlFor(fetch))).toContain("LIMIT 20");
            expect(result.length).toBe(10);
            expect(result[0]).toEqual(["event_10", 90]);
        });

        test("rejects on a failed response", async () => {
            fetch.mockResolvedValue({ ok: false, statusText: "Unauthorized" });

            await expect(
                getEventCountsByName(api, "example.com", "7d", "UTC"),
            ).rejects.toThrow("Unauthorized");
        });
    });

    describe("getEventPropsCounts", () => {
        test("groups prop payloads for one named event", async () => {
            fetch.mockResolvedValue(
                createFetchResponse({
                    data: [
                        { eventProps: "{voice:ryan}", count: 50 },
                        { eventProps: "{voice:norman}", count: 20 },
                    ],
                }),
            );

            const result = await getEventPropsCounts(
                api,
                "example.com",
                "playback_started",
                "7d",
                "UTC",
            );

            const sql = normalize(sqlFor(fetch));
            expect(sql).toContain("AND blob16 = 'playback_started'");
            expect(sql).toContain("AND blob17 != ''");
            expect(result).toEqual([
                ["{voice:ryan}", 50],
                ["{voice:norman}", 20],
            ]);
        });
    });

    describe("getEventTotal", () => {
        test("returns the summed count", async () => {
            fetch.mockResolvedValue(
                createFetchResponse({ data: [{ count: 230 }] }),
            );

            const result = await getEventTotal(api, "example.com", "7d", "UTC");
            expect(result).toBe(230);
        });

        test("returns 0 when there are no rows", async () => {
            fetch.mockResolvedValue(createFetchResponse({ data: [] }));

            const result = await getEventTotal(api, "example.com", "7d", "UTC");
            expect(result).toBe(0);
        });
    });
});

describe("event value aggregations", () => {
    const api = new AnalyticsEngineAPI("test_account", "test_token");
    let fetch: Mock;

    beforeEach(() => {
        fetch = global.fetch = vi.fn();
        fetch.mockResolvedValue(createFetchResponse({ data: [] }));
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2024-01-18T09:33:02").getTime());
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    const win = { start: new Date("2024-01-11T00:00:00Z"), end: new Date("2024-01-18T00:00:00Z") };
    const sql = async (agg: EventAggregate) => {
        await getEventValueStats(api, "example.com", agg, win, "UTC");
        return normalize(sqlFor(fetch));
    };

    /**
     * SAMPLING IS WHAT THESE TESTS ARE REALLY GUARDING. Analytics Engine may store one
     * row for many real events, so the naive spelling of each aggregation is silently
     * wrong -- and wrong in a way no reader of the dashboard could detect. These pin
     * the weighted forms.
     */
    test("sum scales each value by the sample interval", async () => {
        expect(await sql("sum")).toContain("SUM(double4 * _sample_interval) as stat");
    });

    test("avg is the sampled total over the sampled count, not AVG()", async () => {
        const q = await sql("avg");
        expect(q).toContain(
            "SUM(double4 * _sample_interval) / SUM(_sample_interval) as stat",
        );
        // AVG(double4) would weight every STORED row equally, so a heavily sampled
        // bucket would count the same as an unsampled one.
        expect(q).not.toContain("AVG(double4)");
    });

    test.each([
        ["p50", "0.5"],
        ["p90", "0.9"],
        ["p99", "0.99"],
    ] as const)("%s uses the weighted quantile at %s", async (agg, q) => {
        expect(await sql(agg)).toContain(
            `quantileExactWeighted(${q})(double4, _sample_interval) as stat`,
        );
    });

    /**
     * collect.ts writes eventValue: 0 for every event sent without a value, so the
     * dataset cannot tell "no value" from "zero". Left in, an event fired 10,000 times
     * without a value would drag every percentile to 0.
     */
    test("value aggregations exclude rows carrying no value", async () => {
        for (const agg of ["sum", "avg", "p50", "p90", "p99"] as const) {
            expect(await sql(agg)).toContain("AND double4 != 0");
        }
    });

    test("plain counts do NOT exclude them -- a valueless event is still an event", async () => {
        await getEventCountsByName(api, "example.com", win, "UTC");
        expect(normalize(sqlFor(fetch))).not.toContain("AND double4 != 0");
    });

    // A statistic without its sample size cannot be judged: a p99 over three events is
    // noise. The count is part of the query's contract, not a UI nicety.
    test("every row carries its sample size", async () => {
        const q = await sql("p99");
        expect(q).toContain("SUM(_sample_interval) as count");
    });

    test("orders by the statistic, so the slowest thing is first", async () => {
        expect(await sql("p99")).toContain("ORDER BY stat DESC");
    });

    test("still scoped to custom events only", async () => {
        expect(await sql("p90")).toContain("AND blob16 != ''");
    });

    test("returns [name, stat, count] triples", async () => {
        fetch.mockResolvedValue(
            createFetchResponse({
                data: [{ eventName: "synth_ms", stat: 812.5, count: 4210 }],
            }),
        );
        const rows = await getEventValueStats(api, "example.com", "p90", win, "UTC");
        expect(rows).toEqual([["synth_ms", 812.5, 4210]]);
    });

    test("isEventAggregate accepts the six and rejects anything else", () => {
        for (const a of EVENT_AGGREGATES) expect(isEventAggregate(a)).toBe(true);
        for (const a of ["p95", "median", "COUNT", "", null, 5])
            expect(isEventAggregate(a)).toBe(false);
    });
});
