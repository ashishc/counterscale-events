import { describe, expect, test } from "vitest";

import {
    allowedBuckets,
    BUCKETS,
    defaultBucket,
    getBucketById,
    intervalLengthMinutes,
    MAX_BUCKETS,
    resolveBucket,
} from "../buckets";

describe("bucket catalogue", () => {
    test("offers 1m / 5m / 30m / 1h / 1d", () => {
        expect(BUCKETS.map((b) => b.id)).toEqual([
            "1m",
            "5m",
            "30m",
            "1h",
            "1d",
        ]);
    });

    test("is ordered finest to coarsest", () => {
        const widths = BUCKETS.map((b) => b.minutes);
        expect(widths).toEqual([...widths].sort((a, b) => a - b));
    });

    test("maps each bucket to a supported toStartOfInterval unit", () => {
        // Analytics Engine supports YEAR/MONTH/DAY/HOUR/MINUTE/SECOND
        for (const b of BUCKETS) {
            expect(["MINUTE", "HOUR", "DAY"]).toContain(b.unit);
            expect(b.count).toBeGreaterThan(0);
        }
    });

    test("does not offer second-level buckets", () => {
        // deliberately excluded: sampling makes per-second counts spiky, not precise
        expect(BUCKETS.some((b) => b.minutes < 1)).toBe(false);
    });
});

describe("intervalLengthMinutes", () => {
    test.each([
        ["60m", 60],
        ["6h", 360],
        ["today", 1440],
        ["yesterday", 1440],
        ["1d", 1440],
        ["7d", 10080],
        ["30d", 43200],
        ["90d", 129600],
    ])("%s is %i minutes", (interval, expected) => {
        expect(intervalLengthMinutes(interval)).toBe(expected);
    });

    test("degrades instead of throwing on bad input", () => {
        // this feeds the picker rendered inside the dashboard; a throw here
        // would take the whole dashboard down
        // @ts-ignore deliberately wrong (see auth.test.ts: not @ts-expect-error,
        // because with `strict` off there is no error here to expect)
        expect(intervalLengthMinutes(undefined)).toBe(1440);
        expect(intervalLengthMinutes("")).toBe(1440);
        expect(intervalLengthMinutes("banana")).toBe(1440);
    });
});

describe("allowedBuckets", () => {
    test("never exceeds MAX_BUCKETS points", () => {
        for (const interval of ["60m", "6h", "today", "1d", "7d", "30d", "90d"]) {
            const rangeMinutes = intervalLengthMinutes(interval);
            for (const b of allowedBuckets(interval)) {
                expect(
                    rangeMinutes / b.minutes,
                    `${interval} @ ${b.id}`,
                ).toBeLessThanOrEqual(MAX_BUCKETS);
            }
        }
    });

    test("offers minute granularity on short ranges", () => {
        expect(allowedBuckets("60m").map((b) => b.id)).toContain("1m");
        expect(allowedBuckets("6h").map((b) => b.id)).toContain("5m");
    });

    test("withholds 1-minute buckets from long ranges", () => {
        // 1m over 90 days is ~129,600 points
        expect(allowedBuckets("90d").map((b) => b.id)).not.toContain("1m");
        expect(allowedBuckets("30d").map((b) => b.id)).not.toContain("1m");
        expect(allowedBuckets("7d").map((b) => b.id)).not.toContain("1m");
    });

    test("always yields at least two points", () => {
        // a single-point area chart renders nothing at all
        for (const interval of ["60m", "6h", "today", "1d", "7d", "30d", "90d"]) {
            const rangeMinutes = intervalLengthMinutes(interval);
            for (const b of allowedBuckets(interval)) {
                expect(
                    rangeMinutes / b.minutes,
                    `${interval} @ ${b.id}`,
                ).toBeGreaterThanOrEqual(2);
            }
        }
    });

    test("never offers a bucket as wide as the range", () => {
        // 60m bucketed hourly, or 1d bucketed daily, would be one point
        expect(allowedBuckets("60m").map((b) => b.id)).not.toContain("1h");
        expect(allowedBuckets("60m").map((b) => b.id)).not.toContain("1d");
        expect(allowedBuckets("1d").map((b) => b.id)).not.toContain("1d");
    });

    test("always returns at least one option", () => {
        for (const interval of ["60m", "6h", "today", "7d", "90d", "nonsense"]) {
            expect(allowedBuckets(interval).length).toBeGreaterThan(0);
        }
    });
});

describe("defaultBucket", () => {
    // the pre-existing ranges must keep their previous granularity
    test.each([
        ["today", "1h"],
        ["yesterday", "1h"],
        ["1d", "1h"],
        ["7d", "1d"],
        ["30d", "1d"],
        ["90d", "1d"],
    ])("%s defaults to %s (unchanged)", (interval, expected) => {
        expect(defaultBucket(interval).id).toBe(expected);
    });

    test.each([
        ["60m", "1m"],
        ["6h", "5m"],
    ])("%s defaults to %s", (interval, expected) => {
        expect(defaultBucket(interval).id).toBe(expected);
    });

    test("a default is always an allowed option", () => {
        for (const interval of ["60m", "6h", "today", "1d", "7d", "30d", "90d"]) {
            const d = defaultBucket(interval);
            expect(allowedBuckets(interval).map((b) => b.id)).toContain(d.id);
        }
    });
});

describe("resolveBucket", () => {
    test("honors a valid request", () => {
        expect(resolveBucket("60m", "5m").id).toBe("5m");
        expect(resolveBucket("6h", "30m").id).toBe("30m");
        expect(resolveBucket("1d", "5m").id).toBe("5m");
    });

    test("falls back to the default when absent", () => {
        expect(resolveBucket("60m", undefined).id).toBe("1m");
        expect(resolveBucket("7d", undefined).id).toBe("1d");
    });

    test("clamps a request that is too fine for the range", () => {
        expect(resolveBucket("90d", "1m").id).toBe("1d");
        expect(resolveBucket("30d", "5m").id).toBe("1d");
    });

    test("ignores unknown ids rather than throwing", () => {
        expect(resolveBucket("60m", "3fortnights").id).toBe("1m");
        expect(resolveBucket("60m", "").id).toBe("1m");
    });

    test("getBucketById round-trips every catalogue entry", () => {
        for (const b of BUCKETS) {
            expect(getBucketById(b.id)).toEqual(b);
        }
        expect(getBucketById("nope")).toBeUndefined();
    });
});
