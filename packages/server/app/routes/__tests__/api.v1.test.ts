import { describe, expect, test, beforeEach, vi } from "vitest";

import { loader as metaLoader } from "../api.v1.meta";
import { loader as statsLoader } from "../api.v1.stats";
import { loader as timeseriesLoader } from "../api.v1.timeseries";
import { loader as eventsLoader } from "../api.v1.breakdown";
import { loader as breakdownLoader } from "../api.v1.breakdown";

function makeContext(overrides: Record<string, unknown> = {}) {
    return {
        analyticsEngine: {
            getSitesOrderedByHits: vi.fn().mockResolvedValue([["example.com", 10]]),
            getCounts: vi.fn().mockResolvedValue({
                views: 1000,
                visitors: 250,
                bounces: 100,
            }),
            getViewsGroupedByInterval: vi.fn().mockResolvedValue([
                ["2024-01-18 08:00:00", { views: 5, visitors: 2, bounces: 1 }],
                ["2024-01-18 08:05:00", { views: 0, visitors: 0, bounces: 0 }],
            ]),
            getAllCountsByColumn: vi.fn().mockResolvedValue({
                "/reader": { views: 90, visitors: 40, bounces: 5 },
                "/": { views: 200, visitors: 80, bounces: 20 },
            }),
            ...overrides,
        },
        // auth disabled and no API token -> open, like the dashboard default
        cloudflare: { env: {} as Env },
    };
}

function req(path: string, headers: Record<string, string> = {}) {
    return new Request(`https://example.com${path}`, { headers });
}

async function body(res: Response) {
    return JSON.parse(await res.text());
}

describe("GET /api/v1/meta", () => {
    test("describes sites, intervals, buckets and caveats", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await metaLoader({ context, request: req("/api/v1/meta") });
        const data = await body(res);

        expect(res.status).toBe(200);
        expect(data.version).toBe("v1");
        expect(data.sites).toEqual(["example.com"]);
        expect(data.intervals).toContain("60m");
        expect(data.buckets.map((b: any) => b.id)).toEqual([
            "1m",
            "5m",
            "30m",
            "1h",
            "1d",
        ]);
        // an agent must be told which buckets are legal per range
        expect(data.bucketsByInterval["60m"].allowed).toContain("1m");
        expect(data.bucketsByInterval["90d"].allowed).not.toContain("1m");
        expect(data.bucketsByInterval["7d"].default).toBe("1d");
        // and warned that zeros under an event scope are not measurements
        expect(
            data.dataModel.visitorsAndBounceUnderEventScope,
        ).toMatch(/ALWAYS 0/);
        expect(data.caveats.sampling).toMatch(/estimates/);
    });

    test("is never cached", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await metaLoader({ context, request: req("/api/v1/meta") });
        expect(res.headers.get("Cache-Control")).toBe("no-store");
        expect(res.headers.get("Content-Type")).toMatch(/application\/json/);
    });
});

describe("auth", () => {
    test("401s as JSON rather than redirecting when a token is required", async () => {
        const context = makeContext();
        context.cloudflare.env = { CF_API_TOKEN: "secret" } as Env;

        // @ts-expect-error partial context
        const res = await statsLoader({
            context,
            request: req("/api/v1/stats?site=example.com"),
        });

        // a redirect would hand an agent an HTML login page
        expect(res.status).toBe(401);
        expect(res.headers.get("Content-Type")).toMatch(/application\/json/);
        expect((await body(res)).error).toBe("Unauthorized");
    });

    test("accepts the shared bearer token", async () => {
        const context = makeContext();
        context.cloudflare.env = { CF_API_TOKEN: "secret" } as Env;

        // @ts-expect-error partial context
        const res = await statsLoader({
            context,
            request: req("/api/v1/stats?site=example.com", {
                Authorization: "Bearer secret",
            }),
        });

        expect(res.status).toBe(200);
    });

    test("rejects a wrong token", async () => {
        const context = makeContext();
        context.cloudflare.env = { CF_API_TOKEN: "secret" } as Env;

        // @ts-expect-error partial context
        const res = await statsLoader({
            context,
            request: req("/api/v1/stats?site=example.com", {
                Authorization: "Bearer nope",
            }),
        });

        expect(res.status).toBe(401);
    });
});

describe("GET /api/v1/stats", () => {
    test("returns totals with a computed bounce rate", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await statsLoader({
            context,
            request: req("/api/v1/stats?site=example.com&interval=7d"),
        });
        const data = await body(res);

        expect(data.views).toBe(1000);
        expect(data.visitors).toBe(250);
        expect(data.bounceRate).toBeCloseTo(0.4);
        expect(data.sampled).toBe(true);
    });

    test("under an event scope reports a count and omits visitor metrics", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await statsLoader({
            context,
            request: req(
                "/api/v1/stats?site=example.com&eventName=playback_started",
            ),
        });
        const data = await body(res);

        expect(data.eventName).toBe("playback_started");
        expect(data.count).toBe(1000);
        // these are structurally zero for events; reporting them would mislead
        expect(data).not.toHaveProperty("visitors");
        expect(data).not.toHaveProperty("bounceRate");
    });

    test("400s without a site", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await statsLoader({ context, request: req("/api/v1/stats") });

        expect(res.status).toBe(400);
        expect((await body(res)).error).toMatch(/site/);
    });

    test("400s on an unsupported interval", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await statsLoader({
            context,
            request: req("/api/v1/stats?site=example.com&interval=3fortnights"),
        });
        const data = await body(res);

        expect(res.status).toBe(400);
        expect(data.supported).toContain("7d");
    });

    test("502s when Analytics Engine fails", async () => {
        const context = makeContext({
            getCounts: vi.fn().mockRejectedValue(new Error("boom")),
        });
        vi.spyOn(console, "error").mockImplementation(() => {});

        // @ts-expect-error partial context
        const res = await statsLoader({
            context,
            request: req("/api/v1/stats?site=example.com"),
        });

        expect(res.status).toBe(502);
    });
});

describe("GET /api/v1/timeseries", () => {
    test("returns a dense series with the requested bucket", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await timeseriesLoader({
            context,
            request: req(
                "/api/v1/timeseries?site=example.com&interval=60m&bucket=5m",
            ),
        });
        const data = await body(res);

        expect(data.bucket).toBe("5m");
        expect(data.bucketMinutes).toBe(5);
        expect(data.series).toEqual([
            { timestamp: "2024-01-18 08:00:00", views: 5, visitors: 2, bounces: 1 },
            { timestamp: "2024-01-18 08:05:00", views: 0, visitors: 0, bounces: 0 },
        ]);

        expect(
            context.analyticsEngine.getViewsGroupedByInterval,
        ).toHaveBeenCalledWith(
            "example.com",
            "MINUTE",
            expect.any(Date),
            expect.any(Date),
            "Etc/UTC",
            {},
            5,
        );
    });

    test("supports 1-minute granularity on a short range", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await timeseriesLoader({
            context,
            request: req(
                "/api/v1/timeseries?site=example.com&interval=60m&bucket=1m",
            ),
        });

        expect(res.status).toBe(200);
        expect(
            context.analyticsEngine.getViewsGroupedByInterval,
        ).toHaveBeenCalledWith(
            "example.com",
            "MINUTE",
            expect.any(Date),
            expect.any(Date),
            "Etc/UTC",
            {},
            1,
        );
    });

    test("400s instead of silently clamping too-fine a bucket", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await timeseriesLoader({
            context,
            request: req(
                "/api/v1/timeseries?site=example.com&interval=90d&bucket=1m",
            ),
        });
        const data = await body(res);

        // an agent must know it did not get the resolution it asked for
        expect(res.status).toBe(400);
        expect(data.error).toMatch(/too fine/);
        expect(data.allowed).toContain("1d");
    });

    test("400s on an unknown bucket", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await timeseriesLoader({
            context,
            request: req(
                "/api/v1/timeseries?site=example.com&interval=60m&bucket=1fortnight",
            ),
        });

        expect(res.status).toBe(400);
        expect((await body(res)).error).toMatch(/Unknown bucket/);
    });

    test("under an event scope returns a single count series", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await timeseriesLoader({
            context,
            request: req(
                "/api/v1/timeseries?site=example.com&interval=60m&eventName=playback_started",
            ),
        });
        const data = await body(res);

        expect(data.eventName).toBe("playback_started");
        expect(data.series[0]).toEqual({
            timestamp: "2024-01-18 08:00:00",
            count: 5,
        });
        expect(data.series[0]).not.toHaveProperty("visitors");
    });
});

describe("GET /api/v1/breakdown", () => {
    test("returns rows sorted busiest first", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await breakdownLoader({
            context,
            request: req(
                "/api/v1/breakdown?site=example.com&interval=7d&dimension=path",
            ),
        });
        const data = await body(res);

        expect(data.dimension).toBe("path");
        expect(data.rows.map((r: any) => r.value)).toEqual(["/", "/reader"]);
    });

    test("400s on a missing or unsupported dimension", async () => {
        const context = makeContext();

        // @ts-expect-error partial context
        const missing = await breakdownLoader({
            context,
            request: req("/api/v1/breakdown?site=example.com"),
        });
        expect(missing.status).toBe(400);

        // @ts-expect-error partial context
        const bad = await breakdownLoader({
            context,
            request: req("/api/v1/breakdown?site=example.com&dimension=zodiac"),
        });
        expect(bad.status).toBe(400);
        expect((await body(bad)).supported).toContain("country");
    });

    test("combines a dimension with an event scope", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        const res = await eventsLoader({
            context,
            request: req(
                "/api/v1/breakdown?site=example.com&dimension=path&eventName=playback_started",
            ),
        });
        const data = await body(res);

        expect(data.eventName).toBe("playback_started");
        // queries now take an absolute window, so the current partial bucket is
        // included -- the interval string floored it away
        expect(context.analyticsEngine.getAllCountsByColumn).toHaveBeenCalledWith(
            "example.com",
            "path",
            { start: expect.any(Date), end: expect.any(Date) },
            "Etc/UTC",
            { eventName: "playback_started" },
            1,
            10,
        );
    });
});

describe("unknown /api/v1 paths", () => {
    test("404s as JSON instead of falling through to the HTML 404 page", async () => {
        const { loader } = await import("../api.v1.$");

        // @ts-expect-error partial args
        const res = await loader({ request: req("/api/v1/nonexistent") });
        const data = await body(res);

        // the app-wide splat route renders HTML with HTTP 200; an agent parsing
        // that gets a JSON syntax error instead of a usable message
        expect(res.status).toBe(404);
        expect(res.headers.get("Content-Type")).toMatch(/application\/json/);
        expect(data.error).toMatch(/Unknown endpoint/);
        expect(data.endpoints).toContain("/api/v1/meta");
    });
});

describe("pagination and limits", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    test("clamps limit into range", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        await breakdownLoader({
            context,
            request: req(
                "/api/v1/breakdown?site=example.com&dimension=path&limit=9999",
            ),
        });

        const call = context.analyticsEngine.getAllCountsByColumn.mock.calls[0];
        expect(call[6]).toBe(100); // limit capped
    });

    test("falls back to defaults for junk pagination", async () => {
        const context = makeContext();
        // @ts-expect-error partial context
        await breakdownLoader({
            context,
            request: req(
                "/api/v1/breakdown?site=example.com&dimension=path&limit=abc&page=-4",
            ),
        });

        const call = context.analyticsEngine.getAllCountsByColumn.mock.calls[0];
        expect(call[5]).toBe(1); // page
        expect(call[6]).toBe(10); // limit
    });
});
