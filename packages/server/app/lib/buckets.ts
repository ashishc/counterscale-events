/**
 * Timeline bucket granularity.
 *
 * Analytics Engine's toStartOfInterval supports YEAR/MONTH/DAY/HOUR/MINUTE/SECOND,
 * and the `timestamp` column is a second-resolution DateTime -- so 1 minute is
 * comfortably expressible. What actually constrains granularity is bucket COUNT:
 * every bucket is a JSON row from the SQL API and a point in the chart, so
 * 1-minute buckets over 90 days (129,600 points) is not a chart, it is a denial
 * of service on the browser.
 *
 * Each bucket size is therefore only offered for ranges where it yields at most
 * MAX_BUCKETS points. SECOND is deliberately not offered: once Analytics Engine
 * samples, a single retained row contributes its whole _sample_interval, so
 * second-level buckets read as spiky noise rather than higher precision.
 */

export type BucketUnit = "MINUTE" | "HOUR" | "DAY";

export interface BucketSpec {
    /** stable id used in the `bucket` search param */
    id: string;
    /** short label for the picker */
    label: string;
    /** unit passed to toStartOfInterval */
    unit: BucketUnit;
    /** interval count passed to toStartOfInterval */
    count: number;
    /** bucket width in minutes, used for the bucket-count guard */
    minutes: number;
    /** noun used in the chart caption, e.g. "per 5 minutes" */
    caption: string;
}

/** Keep charts readable and responses small. */
export const MAX_BUCKETS = 600;

export const BUCKETS: BucketSpec[] = [
    {
        id: "1m",
        label: "1 minute",
        unit: "MINUTE",
        count: 1,
        minutes: 1,
        caption: "per minute",
    },
    {
        id: "5m",
        label: "5 minutes",
        unit: "MINUTE",
        count: 5,
        minutes: 5,
        caption: "per 5 minutes",
    },
    {
        id: "30m",
        label: "30 minutes",
        unit: "MINUTE",
        count: 30,
        minutes: 30,
        caption: "per 30 minutes",
    },
    {
        id: "1h",
        label: "1 hour",
        unit: "HOUR",
        count: 1,
        minutes: 60,
        caption: "per hour",
    },
    {
        id: "1d",
        label: "1 day",
        unit: "DAY",
        count: 1,
        minutes: 60 * 24,
        caption: "per day",
    },
];

export function getBucketById(id: string | undefined): BucketSpec | undefined {
    return BUCKETS.find((b) => b.id === id);
}

/**
 * Nominal length of a range preset, in minutes. Used only to decide which
 * bucket sizes are offered -- "today" is treated as a whole day (its worst case)
 * so the option list does not change as the day progresses.
 */
export function intervalLengthMinutes(interval: string): number {
    // Defensive: this feeds the bucket picker, which renders inside the dashboard.
    // A missing or malformed interval must degrade to a sane range rather than
    // throw and take the whole dashboard down with it.
    if (typeof interval !== "string" || interval === "") {
        return 24 * 60;
    }

    switch (interval) {
        case "60m":
            return 60;
        case "6h":
            return 6 * 60;
        case "today":
        case "yesterday":
        case "1d":
            return 24 * 60;
        default: {
            const days = Number(interval.split("d")[0]);
            return (Number.isFinite(days) && days > 0 ? days : 1) * 24 * 60;
        }
    }
}

/**
 * Bucket sizes that stay under MAX_BUCKETS for a window of `rangeMinutes`.
 *
 * Takes a raw length rather than an interval name so it works for a custom
 * absolute range too, which has no preset to look up.
 */
export function allowedBucketsForMinutes(rangeMinutes: number): BucketSpec[] {
    const allowed = BUCKETS.filter((b) => {
        const points = rangeMinutes / b.minutes;
        // A bucket as wide as the range yields a single point, and a one-point
        // area chart draws nothing at all -- so require at least two.
        if (points < 2) return false;
        return points <= MAX_BUCKETS;
    });

    // always leave at least one usable option, even for a very short window
    return allowed.length > 0 ? allowed : [BUCKETS[0]];
}

/** Bucket sizes that stay under MAX_BUCKETS for the given range preset. */
export function allowedBuckets(interval: string): BucketSpec[] {
    return allowedBucketsForMinutes(intervalLengthMinutes(interval));
}

/** Finest bucket that keeps a window of `rangeMinutes` legible. */
export function defaultBucketForMinutes(rangeMinutes: number): BucketSpec {
    const allowed = allowedBucketsForMinutes(rangeMinutes);
    return (
        allowed.find((b) => rangeMinutes / b.minutes <= 120) ??
        allowed[allowed.length - 1]
    );
}

/**
 * Resolves a requested bucket against an arbitrary window length, for custom
 * ranges that have no interval preset.
 */
export function resolveBucketForMinutes(
    rangeMinutes: number,
    requestedId?: string,
): BucketSpec {
    const requested = getBucketById(requestedId);
    if (!requested) return defaultBucketForMinutes(rangeMinutes);

    const allowed = allowedBucketsForMinutes(rangeMinutes);
    return allowed.some((b) => b.id === requested.id)
        ? requested
        : defaultBucketForMinutes(rangeMinutes);
}

/**
 * Default bucket per range. This is an explicit table rather than a threshold
 * heuristic: the defaults for the pre-existing ranges are deliberately unchanged
 * (hourly for a day, daily for a week or more), and the two new short ranges get
 * the finest granularity that still reads well.
 */
const DEFAULT_BUCKET_BY_INTERVAL: Record<string, string> = {
    "60m": "1m",
    "6h": "5m",
    today: "1h",
    yesterday: "1h",
    "1d": "1h",
    "7d": "1d",
    "30d": "1d",
    "90d": "1d",
};

export function defaultBucket(interval: string): BucketSpec {
    const allowed = allowedBuckets(interval);

    const preferred = getBucketById(DEFAULT_BUCKET_BY_INTERVAL[interval]);
    if (preferred && allowed.some((b) => b.id === preferred.id)) {
        return preferred;
    }

    // unknown range: finest option that keeps the chart legible
    const rangeMinutes = intervalLengthMinutes(interval);
    return (
        allowed.find((b) => rangeMinutes / b.minutes <= 120) ??
        allowed[allowed.length - 1]
    );
}

/**
 * Resolves the requested bucket against the range, falling back to the default
 * when it is missing or would produce too many points. Never throws -- a stale
 * or hand-edited `bucket` param degrades to something sensible.
 */
export function resolveBucket(
    interval: string,
    requestedId?: string,
): BucketSpec {
    const requested = getBucketById(requestedId);
    if (!requested) return defaultBucket(interval);

    const allowed = allowedBuckets(interval);
    return allowed.some((b) => b.id === requested.id)
        ? requested
        : defaultBucket(interval);
}
