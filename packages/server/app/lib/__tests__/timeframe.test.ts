import { describe, expect, test } from "vitest";

import {
    DEFAULT_RELATIVE,
    formatStamp,
    MIN_WINDOW_MINUTES,
    parseStamp,
    QUICK_RANGES,
    relativeUnit,
    resolveTimeframe,
    resolveTimeframeFromParams,
    validateRelative,
    validateWindow,
} from "../timeframe";

// Suite runs under TZ=EST; stamps are local time by design.
// `now` is injected everywhere so windows are deterministic.
const NOW = new Date(2026, 6, 3, 12, 0); // 03 07 2026 12:00 local

describe("parseStamp", () => {
    test("parses DD MM YYYY HH:MM", () => {
        const d = parseStamp("03 07 2026 09:30")!;
        expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()])
            .toEqual([2026, 6, 3, 9, 30]);
    });

    test("accepts unpadded parts and extra whitespace", () => {
        expect(parseStamp("3 7 2026 9:30")).not.toBeNull();
        expect(parseStamp("  03   07   2026   09:30 ")).not.toBeNull();
    });

    test("rejects malformed input", () => {
        for (const bad of [
            "",
            "03/07/2026 09:30",
            "2026 07 03 09:30",
            "03 07 2026",
            "03 07 2026 09:30:00",
            "03 07 26 09:30",
        ]) {
            expect(parseStamp(bad), bad).toBeNull();
        }
    });

    test("rejects out-of-range parts", () => {
        expect(parseStamp("03 13 2026 09:30")).toBeNull();
        expect(parseStamp("00 07 2026 09:30")).toBeNull();
        expect(parseStamp("03 07 2026 24:00")).toBeNull();
        expect(parseStamp("03 07 2026 09:60")).toBeNull();
    });

    test("rejects impossible dates instead of rolling over", () => {
        // Date() would turn 31 Feb into 3 March
        expect(parseStamp("31 02 2026 09:30")).toBeNull();
        expect(parseStamp("29 02 2026 00:00")).toBeNull();
        expect(parseStamp("29 02 2024 00:00")).not.toBeNull(); // real leap day
    });

    test("round-trips with formatStamp", () => {
        expect(formatStamp(parseStamp("03 07 2026 09:05")!)).toBe("03 07 2026 09:05");
        expect(formatStamp(new Date(2026, 0, 1, 0, 0))).toBe("01 01 2026 00:00");
    });
});

describe("relativeUnit", () => {
    test("maps ids to minutes", () => {
        expect(relativeUnit("m").minutes).toBe(1);
        expect(relativeUnit("h").minutes).toBe(60);
        expect(relativeUnit("d").minutes).toBe(1440);
    });

    test("falls back to days for anything unknown", () => {
        expect(relativeUnit("weeks").id).toBe("d");
        expect(relativeUnit(null).id).toBe("d");
    });
});

describe("validateRelative", () => {
    test("accepts a whole positive amount", () => {
        expect(validateRelative(45, "m")).toBeNull();
        expect(validateRelative(1, "d")).toBeNull();
    });

    test("rejects zero, negatives and fractions", () => {
        expect(validateRelative(0, "m")).toMatch(/whole number/);
        expect(validateRelative(-5, "h")).toMatch(/whole number/);
        expect(validateRelative(1.5, "h")).toMatch(/whole number/);
        expect(validateRelative(NaN, "h")).toMatch(/whole number/);
    });

    test("rejects beyond retention", () => {
        expect(validateRelative(91, "d")).toMatch(/not retained/);
    });
});

describe("validateWindow", () => {
    const at = (h: number, m = 0) => new Date(2026, 6, 3, h, m);

    test("accepts a sane window", () => {
        expect(validateWindow(at(9), at(10))).toBeNull();
    });

    test("rejects inverted or empty windows", () => {
        expect(validateWindow(at(10), at(9))).toMatch(/after the start/);
        expect(validateWindow(at(9), at(9))).toMatch(/after the start/);
    });

    test("rejects sub-minimum and beyond-retention windows", () => {
        expect(validateWindow(at(9, 0), at(9, MIN_WINDOW_MINUTES - 1))).toMatch(/at least/);
        expect(validateWindow(new Date(2026, 0, 1), new Date(2026, 5, 1))).toMatch(
            /not retained/,
        );
    });
});

describe("resolveTimeframe — relative mode", () => {
    test("composes an arbitrary amount and unit", () => {
        const tf = resolveTimeframe({ last: "45", unit: "m" }, NOW);
        expect(tf.mode).toBe("relative");
        expect(tf.minutes).toBe(45);
        expect(tf.last).toEqual({ amount: 45, unit: "m" });
        expect(tf.end).toEqual(NOW);
        expect(formatStamp(tf.start)).toBe("03 07 2026 11:15");
    });

    test("handles hours and days", () => {
        expect(resolveTimeframe({ last: "6", unit: "h" }, NOW).minutes).toBe(360);
        expect(resolveTimeframe({ last: "7", unit: "d" }, NOW).minutes).toBe(10080);
    });

    test("the window always ends at now", () => {
        const tf = resolveTimeframe({ last: "30", unit: "m" }, NOW);
        expect(tf.end.getTime()).toBe(NOW.getTime());
    });

    test("defaults when nothing is requested", () => {
        const tf = resolveTimeframe({}, NOW);
        expect(tf.mode).toBe("relative");
        expect(tf.last).toEqual(DEFAULT_RELATIVE);
        expect(tf.error).toBeUndefined();
    });

    test("reports a bad amount and falls back", () => {
        const tf = resolveTimeframe({ last: "-3", unit: "h" }, NOW);
        expect(tf.mode).toBe("relative");
        expect(tf.last).toEqual(DEFAULT_RELATIVE);
        expect(tf.error).toMatch(/whole number/);
    });

    test("an unknown unit degrades to days rather than failing", () => {
        const tf = resolveTimeframe({ last: "2", unit: "fortnights" }, NOW);
        expect(tf.last).toEqual({ amount: 2, unit: "d" });
    });
});

describe("resolveTimeframe — absolute mode", () => {
    test("uses an explicit window", () => {
        const tf = resolveTimeframe(
            { from: "03 07 2026 09:00", to: "03 07 2026 10:30" },
            NOW,
        );
        expect(tf.mode).toBe("absolute");
        expect(tf.minutes).toBe(90);
        expect(tf.from).toBe("03 07 2026 09:00");
        expect(tf.to).toBe("03 07 2026 10:30");
    });

    test("absolute wins over relative when both are present", () => {
        const tf = resolveTimeframe(
            { last: "7", unit: "d", from: "03 07 2026 09:00", to: "03 07 2026 10:00" },
            NOW,
        );
        expect(tf.mode).toBe("absolute");
        expect(tf.minutes).toBe(60);
    });

    // A silent fallback would chart a different window than the one requested.
    test.each([
        [{ from: "03 07 2026 09:00" }, /both a start and an end/],
        [{ from: "nope", to: "also bad" }, /DD MM YYYY HH:MM/],
        [{ from: "03 07 2026 10:00", to: "03 07 2026 09:00" }, /after the start/],
        [{ from: "01 01 2020 00:00", to: "01 01 2026 00:00" }, /not retained/],
    ])("reports why %o was rejected", (req, expected) => {
        const tf = resolveTimeframe(req, NOW);
        expect(tf.mode).toBe("relative"); // fell back
        expect(tf.error).toMatch(expected);
    });
});

describe("resolveTimeframe — legacy interval params", () => {
    // old bookmarks must keep working, mapped onto the two-mode model
    test.each(QUICK_RANGES.map((q) => [q.id, q.relative] as const))(
        "%s maps to a relative window",
        (id, relative) => {
            const tf = resolveTimeframe({ interval: id }, NOW);
            expect(tf.mode).toBe("relative");
            expect(tf.last).toEqual(relative);
        },
    );

    test("today becomes an absolute window from midnight to now", () => {
        const tf = resolveTimeframe({ interval: "today" }, NOW);
        expect(tf.mode).toBe("absolute");
        expect(formatStamp(tf.start)).toBe("03 07 2026 00:00");
        expect(formatStamp(tf.end)).toBe("03 07 2026 12:00");
    });

    test("yesterday becomes a full absolute day", () => {
        const tf = resolveTimeframe({ interval: "yesterday" }, NOW);
        expect(tf.mode).toBe("absolute");
        expect(tf.minutes).toBe(1440);
        expect(formatStamp(tf.start)).toBe("02 07 2026 00:00");
        expect(formatStamp(tf.end)).toBe("03 07 2026 00:00");
    });

    test("an unknown interval falls back to the default", () => {
        const tf = resolveTimeframe({ interval: "3fortnights" }, NOW);
        expect(tf.last).toEqual(DEFAULT_RELATIVE);
    });
});

describe("resolveTimeframeFromParams", () => {
    test("reads all four params off a URL", () => {
        const p = new URLSearchParams("last=45&unit=m");
        expect(resolveTimeframeFromParams(p, NOW).minutes).toBe(45);

        const q = new URLSearchParams(
            "from=03+07+2026+09%3A00&to=03+07+2026+10%3A00",
        );
        expect(resolveTimeframeFromParams(q, NOW).mode).toBe("absolute");
    });
});
