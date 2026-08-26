/*eslint @typescript-eslint/no-explicit-any: 0 */
import { Mock, describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import type { AnalyticsEngineDataset } from "@cloudflare/workers-types";
import httpMocks from "node-mocks-http";

import { collectRequestHandler } from "../collect";
import {
    sanitizePlatform,
    MAX_PLATFORM_LENGTH,
    ColumnMappings,
} from "../schema";
import { AnalyticsEngineAPI } from "../query";

const USER_AGENT =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/51.0.2704.103 Safari/537.36";

function makeEnv() {
    return {
        WEB_COUNTER_AE: { writeDataPoint: vi.fn() } as AnalyticsEngineDataset,
    } as Env;
}

function makeRequest(params: Record<string, string>) {
    const query = Object.entries({
        sid: "openaloud",
        h: "app.openaloud.com",
        p: "/reader",
        r: "",
        ...params,
    })
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join("&");

    return httpMocks.createRequest({
        method: "GET",
        url: "https://example.com/collect?" + query,
        headers: { get: (h: string) => ({ "user-agent": USER_AGENT })[h] },
    } as any);
}

const written = (env: Env) =>
    (env.WEB_COUNTER_AE.writeDataPoint as Mock).mock.calls[0][0];

describe("platform column", () => {
    test("is stored in its own blob slot", () => {
        // blob18 -- the dimension exists so several apps can share one deployment
        expect(ColumnMappings.platform).toBe("blob18");

        const env = makeEnv();
        collectRequestHandler(makeRequest({ pf: "android" }) as any, env);
        expect(written(env).blobs[17]).toBe("android");
    });

    test("applies to pageviews and to custom events alike", () => {
        const pv = makeEnv();
        collectRequestHandler(makeRequest({ pf: "macos" }) as any, pv);
        expect(written(pv).blobs[15]).toBe(""); // pageview
        expect(written(pv).blobs[17]).toBe("macos");

        const ev = makeEnv();
        collectRequestHandler(
            makeRequest({ pf: "extension", e: "playback_started" }) as any,
            ev,
        );
        expect(written(ev).blobs[15]).toBe("playback_started");
        expect(written(ev).blobs[17]).toBe("extension");
    });

    test("is empty when the client does not report one", () => {
        const env = makeEnv();
        collectRequestHandler(makeRequest({}) as any, env);
        expect(written(env).blobs[17]).toBe("");
    });

    test("strips quotes, since platform is interpolated into SQL", () => {
        const env = makeEnv();
        collectRequestHandler(
            makeRequest({ pf: "evil' OR 1=1 --" }) as any,
            env,
        );
        expect(written(env).blobs[17]).toBe("evil OR 1=1 --");
    });

    test("caps an over-long value", () => {
        const env = makeEnv();
        collectRequestHandler(makeRequest({ pf: "x".repeat(200) }) as any, env);
        expect(written(env).blobs[17].length).toBe(MAX_PLATFORM_LENGTH);
    });
});

describe("sanitizePlatform", () => {
    test("removes quote and escape characters", () => {
        expect(sanitizePlatform(`a'b"c\\d`)).toBe("abcd");
    });

    test("caps length", () => {
        expect(sanitizePlatform("y".repeat(100)).length).toBe(
            MAX_PLATFORM_LENGTH,
        );
    });
});

describe("querying by platform", () => {
    const api = new AnalyticsEngineAPI("acct", "token");
    let fetch: Mock;

    beforeEach(() => {
        fetch = global.fetch = vi.fn();
        fetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ data: [] }),
        });
    });

    afterEach(() => vi.restoreAllMocks());

    const sql = () => (fetch.mock.calls[0][1].body as string).replace(/\s+/g, " ");

    test("platform works as a filter on any query", () => {
        api.getCounts("openaloud", "7d", "UTC", { platform: "android" });
        expect(sql()).toContain("AND blob18 = 'android'");
    });

    test("getCountByPlatform groups by the platform column", async () => {
        fetch.mockResolvedValue({
            ok: true,
            json: () =>
                Promise.resolve({
                    data: [{ blob18: "android", count: 12 }],
                }),
        });

        await api.getCountByPlatform("openaloud", "7d", "UTC");
        expect(sql()).toContain("blob18");
    });

    test("a platform filter combines with an event scope", () => {
        api.getCounts("openaloud", "7d", "UTC", {
            platform: "macos",
            eventName: "playback_started",
        });

        const q = sql();
        expect(q).toContain("AND blob18 = 'macos'");
        expect(q).toContain("AND blob16 = 'playback_started'");
    });
});
