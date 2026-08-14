/*eslint @typescript-eslint/no-explicit-any: 0 */
import { Mock, describe, expect, test, vi } from "vitest";
import type { AnalyticsEngineDataset } from "@cloudflare/workers-types";
import httpMocks from "node-mocks-http";

import {
    collectRequestHandler,
    normalizeEventProps,
    parseEventValue,
} from "../collect";
import {
    sanitizeEventName,
    MAX_EVENT_NAME_LENGTH,
    MAX_EVENT_PROPS_LENGTH,
} from "../schema";

const USER_AGENT =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/51.0.2704.103 Safari/537.36";

function makeEnv() {
    return {
        WEB_COUNTER_AE: {
            writeDataPoint: vi.fn(),
        } as AnalyticsEngineDataset,
    } as Env;
}

/**
 * Builds a request for either a pageview or a custom event.
 *
 * NOTE: encodes with encodeURIComponent rather than URLSearchParams, to match
 * how the tracker actually encodes (queryParamStringify). URLSearchParams uses
 * form encoding, which turns spaces into "+" -- and the collector decodes with
 * decodeURIComponent, which does not translate "+" back to a space.
 */
function makeRequest(
    params: Record<string, string>,
    headers: Record<string, string> = { "user-agent": USER_AGENT },
) {
    const query = Object.entries({
        sid: "example",
        h: "example.com",
        p: "/reader",
        r: "",
        ...params,
    })
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join("&");

    return httpMocks.createRequest({
        method: "GET",
        url: "https://example.com/collect?" + query,
        headers: {
            get: (header: string) => headers[header],
        },
    } as any);
}

function writtenPoint(env: Env) {
    return (env.WEB_COUNTER_AE.writeDataPoint as Mock).mock.calls[0][0];
}

describe("custom event collection", () => {
    test("writes event name, props and value into their own columns", () => {
        const env = makeEnv();

        collectRequestHandler(
            makeRequest({
                e: "playback_started",
                ep: JSON.stringify({ voice: "ryan", fmt: "epub" }),
                ev: "820",
            }) as any,
            env,
        );

        const point = writtenPoint(env);

        // blob16 = event name, blob17 = event props
        expect(point.blobs[15]).toBe("playback_started");
        // props are stored verbatim, so they survive as parseable JSON
        expect(point.blobs[16]).toBe('{"voice":"ryan","fmt":"epub"}');
        expect(JSON.parse(point.blobs[16])).toEqual({
            voice: "ryan",
            fmt: "epub",
        });
        // double4 = event value
        expect(point.doubles[3]).toBe(820);
    });

    test("events are excluded from visitor and bounce math", () => {
        const env = makeEnv();

        collectRequestHandler(makeRequest({ e: "book_opened" }) as any, env);

        const point = writtenPoint(env);
        expect(point.doubles[0]).toBe(0); // newVisitor
        expect(point.doubles[2]).toBe(0); // bounce
    });

    test("events do not advance the Last-Modified hit state machine", () => {
        const env = makeEnv();

        // a pageview with no if-modified-since sets Last-Modified so the next
        // hit can be counted; an event must NOT, or it would consume a hit and
        // corrupt bounce attribution for surrounding pageviews
        const pageviewResponse = collectRequestHandler(
            makeRequest({}) as any,
            env,
        );
        expect(pageviewResponse.headers.get("Last-Modified")).toBeTruthy();

        const eventResponse = collectRequestHandler(
            makeRequest({ e: "playback_started" }) as any,
            makeEnv(),
        );
        expect(eventResponse.headers.get("Last-Modified")).toBeNull();
    });

    test("events ignore a client-supplied hit type", () => {
        const env = makeEnv();

        // ht=1 would normally mean "new visit"; an event must not claim one
        collectRequestHandler(
            makeRequest({ e: "playback_started", ht: "1" }) as any,
            env,
        );

        const point = writtenPoint(env);
        expect(point.doubles[0]).toBe(0); // newVisitor
        expect(point.doubles[2]).toBe(0); // bounce
    });

    test("pageviews write empty event columns", () => {
        const env = makeEnv();

        collectRequestHandler(makeRequest({}) as any, env);

        const point = writtenPoint(env);
        expect(point.blobs[15]).toBe("");
        expect(point.blobs[16]).toBe("");
        expect(point.doubles[3]).toBe(0);
    });

    test("an empty event name is treated as a pageview", () => {
        const env = makeEnv();

        collectRequestHandler(makeRequest({ e: "" }) as any, env);

        const point = writtenPoint(env);
        expect(point.blobs[15]).toBe("");
        expect(point.doubles[0]).toBe(1); // counted as a visitor, like any pageview
    });

    test("strips quotes and backslashes from event names", () => {
        const env = makeEnv();

        // the AE SQL API has no parameterized queries, so quotes must never
        // reach the query layer
        collectRequestHandler(
            makeRequest({ e: "evil'; SELECT * FROM x --" }) as any,
            env,
        );

        expect(writtenPoint(env).blobs[15]).toBe("evil; SELECT * FROM x --");
    });

    test("truncates over-long event names", () => {
        const env = makeEnv();

        collectRequestHandler(makeRequest({ e: "a".repeat(500) }) as any, env);

        expect(writtenPoint(env).blobs[15].length).toBe(MAX_EVENT_NAME_LENGTH);
    });

    test("non-numeric event values collapse to 0", () => {
        const env = makeEnv();

        collectRequestHandler(
            makeRequest({ e: "playback_started", ev: "not-a-number" }) as any,
            env,
        );

        expect(writtenPoint(env).doubles[3]).toBe(0);
    });

    test("event props are recorded even when value is absent", () => {
        const env = makeEnv();

        collectRequestHandler(
            makeRequest({
                e: "voice_changed",
                ep: '{"voice":"norman"}',
            }) as any,
            env,
        );

        const point = writtenPoint(env);
        expect(point.blobs[16]).toBe('{"voice":"norman"}');
        expect(point.doubles[3]).toBe(0);
    });

    test("over-long props are dropped rather than stored as broken JSON", () => {
        const env = makeEnv();

        const huge = JSON.stringify({ x: "y".repeat(MAX_EVENT_PROPS_LENGTH) });
        collectRequestHandler(
            makeRequest({ e: "playback_started", ep: huge }) as any,
            env,
        );

        // the event itself is still recorded -- only the payload is dropped
        const point = writtenPoint(env);
        expect(point.blobs[15]).toBe("playback_started");
        expect(point.blobs[16]).toBe("");
    });

    test("props containing a quoted apostrophe survive intact", () => {
        const env = makeEnv();

        const props = JSON.stringify({ title: "it's here" });
        collectRequestHandler(
            makeRequest({ e: "book_opened", ep: props }) as any,
            env,
        );

        expect(JSON.parse(writtenPoint(env).blobs[16])).toEqual({
            title: "it's here",
        });
    });
});

// Regression tests for the query-string decoding bugs fixed alongside events.
// These affect every param (path, referrer, UTMs), not just event fields.
describe("query string decoding", () => {
    test("a form-encoded space (+) decodes to a space, not a literal plus", () => {
        const env = makeEnv();

        collectRequestHandler(
            httpMocks.createRequest({
                method: "GET",
                url: "https://example.com/collect?sid=example&h=example.com&p=/a+b&e=my+event",
                headers: { get: (h: string) => ({ "user-agent": USER_AGENT })[h] },
            } as any) as any,
            env,
        );

        const point = writtenPoint(env);
        expect(point.blobs[2]).toBe("/a b"); // path
        expect(point.blobs[15]).toBe("my event"); // event name
    });

    test("a percent-encoded plus stays a plus", () => {
        const env = makeEnv();

        collectRequestHandler(
            makeRequest({ e: "a+b" }) as any, // helper uses encodeURIComponent -> %2B
            env,
        );

        expect(writtenPoint(env).blobs[15]).toBe("a+b");
    });

    test("a value containing '=' is not truncated at the first '='", () => {
        const env = makeEnv();

        collectRequestHandler(
            httpMocks.createRequest({
                method: "GET",
                url: "https://example.com/collect?sid=example&h=example.com&p=/x&e=a%3Db%3Dc",
                headers: { get: (h: string) => ({ "user-agent": USER_AGENT })[h] },
            } as any) as any,
            env,
        );

        expect(writtenPoint(env).blobs[15]).toBe("a=b=c");
    });

    test("a valueless key decodes to empty string, not the text 'undefined'", () => {
        const env = makeEnv();

        collectRequestHandler(
            httpMocks.createRequest({
                method: "GET",
                url: "https://example.com/collect?sid=example&h=example.com&p=/x&r",
                headers: { get: (h: string) => ({ "user-agent": USER_AGENT })[h] },
            } as any) as any,
            env,
        );

        expect(writtenPoint(env).blobs[4]).toBe(""); // referrer
    });
});

describe("end-to-end: a real tracker-emitted URL", () => {
    // Captured from window.counterscale.trackEvent("playback_started", {
    //   props: { voice: "ryan", fmt: "epub" }, value: 820
    // }) running in Chrome against the built loader script. Pinned here so a
    // change to either the tracker's encoding or the collector's parsing is caught.
    const CAPTURED_URL =
        "http://localhost:3004/collect?p=%2F01_legacyInit%2F&h=http%3A%2F%2Flocalhost&r=&sid=your-unique-site-id&e=playback_started&ep=%7B%22voice%22%3A%22ryan%22%2C%22fmt%22%3A%22epub%22%7D&ev=820";

    test("decodes into the expected columns", () => {
        const env = makeEnv();

        collectRequestHandler(
            httpMocks.createRequest({
                method: "GET",
                url: CAPTURED_URL,
                headers: { get: (h: string) => ({ "user-agent": USER_AGENT })[h] },
            } as any) as any,
            env,
        );

        const point = writtenPoint(env);

        expect(point.indexes).toEqual(["your-unique-site-id"]);
        expect(point.blobs[2]).toBe("/01_legacyInit/"); // path
        expect(point.blobs[15]).toBe("playback_started"); // event name
        expect(JSON.parse(point.blobs[16])).toEqual({
            voice: "ryan",
            fmt: "epub",
        });
        expect(point.doubles[3]).toBe(820); // event value

        // and it is not counted as a visit or a bounce
        expect(point.doubles[0]).toBe(0);
        expect(point.doubles[2]).toBe(0);
    });
});

describe("parseEventValue", () => {
    test("parses numbers, rejects junk", () => {
        expect(parseEventValue("820")).toBe(820);
        expect(parseEventValue("1.5")).toBe(1.5);
        expect(parseEventValue("-3")).toBe(-3);
        expect(parseEventValue(undefined)).toBe(0);
        expect(parseEventValue("")).toBe(0);
        expect(parseEventValue("abc")).toBe(0);
        expect(parseEventValue("Infinity")).toBe(0);
        expect(parseEventValue("NaN")).toBe(0);
    });
});

describe("normalizeEventProps", () => {
    test("passes payloads through verbatim", () => {
        expect(normalizeEventProps('{"a":"b\'c"}')).toBe('{"a":"b\'c"}');
        expect(normalizeEventProps(undefined)).toBe("");
        expect(normalizeEventProps("")).toBe("");
    });

    test("drops payloads over the cap", () => {
        expect(normalizeEventProps("x".repeat(MAX_EVENT_PROPS_LENGTH))).toBe(
            "x".repeat(MAX_EVENT_PROPS_LENGTH),
        );
        expect(
            normalizeEventProps("x".repeat(MAX_EVENT_PROPS_LENGTH + 1)),
        ).toBe("");
    });
});

describe("sanitizeEventName", () => {
    test("removes quote and escape characters", () => {
        expect(sanitizeEventName(`a'b"c\\d`)).toBe("abcd");
    });

    test("caps length", () => {
        expect(sanitizeEventName("a".repeat(500)).length).toBe(
            MAX_EVENT_NAME_LENGTH,
        );
    });
});
