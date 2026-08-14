import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { trackEvent } from "../track";
import * as requestModule from "../request";
import { Client } from "../client";

describe("trackEvent", () => {
    const makeRequestMock = vi.fn();
    let checkCacheStatusSpy: ReturnType<typeof vi.spyOn>;

    function makeClient(overrides = {}) {
        return new Client({
            siteId: "test-site",
            reporterUrl: "https://example.com/collect",
            autoTrackPageviews: false,
            ...overrides,
        });
    }

    /** Params of the Nth makeRequest call. */
    function paramsOf(n = 0) {
        return makeRequestMock.mock.calls[n][1];
    }

    beforeEach(() => {
        vi.spyOn(requestModule, "makeRequest").mockImplementation(
            makeRequestMock,
        );
        checkCacheStatusSpy = vi
            .spyOn(requestModule, "checkCacheStatus")
            .mockImplementation(() => Promise.resolve({ ht: 1 }));

        makeRequestMock.mockReset();

        Object.defineProperty(window, "location", {
            writable: true,
            value: {
                pathname: "/reader",
                search: "?book=42",
                host: "example.com",
                hostname: "example.com",
            },
        });

        Object.defineProperty(navigator, "userAgent", {
            writable: true,
            value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        });

        vi.spyOn(document, "querySelector").mockReturnValue(null);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test("sends the event name as the `e` param", () => {
        trackEvent(makeClient(), "playback_started");

        expect(makeRequestMock).toHaveBeenCalledTimes(1);
        expect(paramsOf().e).toBe("playback_started");
    });

    test("JSON-encodes props into `ep` and sends value as `ev`", () => {
        trackEvent(makeClient(), "playback_started", {
            props: { voice: "ryan", fmt: "epub" },
            value: 820,
        });

        expect(paramsOf().ep).toBe('{"voice":"ryan","fmt":"epub"}');
        expect(paramsOf().ev).toBe("820");
    });

    test("omits ep and ev when not supplied", () => {
        trackEvent(makeClient(), "book_opened");

        expect(paramsOf().ep).toBeUndefined();
        expect(paramsOf().ev).toBeUndefined();
    });

    test("omits ep for an empty props object", () => {
        trackEvent(makeClient(), "book_opened", { props: {} });

        expect(paramsOf().ep).toBeUndefined();
    });

    test("omits ev for a non-finite value", () => {
        trackEvent(makeClient(), "book_opened", { value: Infinity });

        expect(paramsOf().ev).toBeUndefined();
    });

    // Regression guard: /cache advances the Last-Modified hit counter that drives
    // visit and bounce attribution. Events must never touch it.
    test("does NOT call checkCacheStatus and does not send a hit type", () => {
        trackEvent(makeClient(), "playback_started");

        expect(checkCacheStatusSpy).not.toHaveBeenCalled();
        expect(paramsOf().ht).toBeUndefined();
    });

    test("attributes the event to the current path and host", () => {
        trackEvent(makeClient(), "playback_started");

        expect(paramsOf().p).toBe("/reader");
        // host is resolved via the DOM against the document base URL, exactly as
        // trackPageview does -- under jsdom that base is http://localhost
        expect(paramsOf().h).toBe("http://localhost");
    });

    test("honors an explicit url override", () => {
        trackEvent(makeClient(), "playback_started", { url: "/other-page" });

        expect(paramsOf().p).toBe("/other-page");
    });

    test("sends the site id", () => {
        trackEvent(makeClient(), "playback_started");

        expect(paramsOf().sid).toBe("test-site");
    });

    test("no-ops on an empty event name", () => {
        trackEvent(makeClient(), "");

        expect(makeRequestMock).not.toHaveBeenCalled();
    });

    test("does not report from localhost by default", () => {
        Object.defineProperty(window, "location", {
            writable: true,
            value: {
                pathname: "/reader",
                search: "",
                host: "localhost:3000",
                hostname: "localhost",
            },
        });

        trackEvent(makeClient(), "playback_started");

        expect(makeRequestMock).not.toHaveBeenCalled();
    });

    test("reports from localhost when reportOnLocalhost is set", () => {
        Object.defineProperty(window, "location", {
            writable: true,
            value: {
                pathname: "/reader",
                search: "",
                host: "localhost:3000",
                hostname: "localhost",
            },
        });

        trackEvent(makeClient({ reportOnLocalhost: true }), "playback_started");

        expect(makeRequestMock).toHaveBeenCalledTimes(1);
    });

    test("does not report when host is empty and not Electron", () => {
        Object.defineProperty(window, "location", {
            writable: true,
            value: {
                pathname: "/reader",
                search: "",
                host: "",
                hostname: "",
            },
        });

        trackEvent(makeClient(), "playback_started");

        expect(makeRequestMock).not.toHaveBeenCalled();
    });
});
