import { describe, expect, test } from "vitest";

import {
    formatDuration,
    formatWindowStamp,
} from "../TimeSeriesChart";

// NOTE: the suite runs under TZ=EST and these format in local time, so the
// inputs below are built with local-time components rather than UTC instants.

describe("formatWindowStamp", () => {
    test("formats as DD MM YYYY HH:MM with zero padding", () => {
        expect(formatWindowStamp(new Date(2026, 6, 3, 9, 5))).toBe(
            "03 07 2026 09:05",
        );
    });

    test("pads single-digit day, month, hour and minute", () => {
        expect(formatWindowStamp(new Date(2026, 0, 1, 0, 0))).toBe(
            "01 01 2026 00:00",
        );
    });

    test("uses a 24-hour clock", () => {
        expect(formatWindowStamp(new Date(2026, 11, 25, 23, 59))).toBe(
            "25 12 2026 23:59",
        );
    });
});

describe("formatDuration", () => {
    const at = (h: number, m: number) => new Date(2026, 6, 3, h, m);

    test.each([
        [at(9, 0), at(9, 1), "1 minute"],
        [at(9, 0), at(9, 30), "30 minutes"],
        [at(9, 0), at(10, 0), "1 hour"],
        [at(9, 0), at(15, 0), "6 hours"],
    ])("%s to %s is %s", (from, to, expected) => {
        expect(formatDuration(from, to)).toBe(expected);
    });

    test("reports whole days for longer windows", () => {
        expect(
            formatDuration(new Date(2026, 6, 1, 0, 0), new Date(2026, 6, 8, 0, 0)),
        ).toBe("7 days");
        expect(
            formatDuration(new Date(2026, 6, 1, 0, 0), new Date(2026, 6, 2, 0, 0)),
        ).toBe("1 day");
    });

    test("singularises correctly and never goes negative", () => {
        expect(formatDuration(at(9, 0), at(9, 0))).toBe("0 minutes");
        // end before start would otherwise produce a negative duration
        expect(formatDuration(at(10, 0), at(9, 0))).toBe("0 minutes");
    });
});
