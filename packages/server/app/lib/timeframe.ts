import { MAX_RETENTION_DAYS } from "./retention";

/**
 * Timeframe model for the dashboard.
 *
 * The viewer makes two independent choices:
 *
 *   1. the **unit of time** (bucket granularity) -- see lib/buckets.ts
 *   2. the **window**, expressed one of two ways:
 *        - RELATIVE: "last N minutes/hours/days", ending now
 *        - ABSOLUTE: an explicit from -> to pair
 *
 * Those are the only two modes. Calendar shortcuts ("Today", "Yesterday") are
 * expressed as absolute windows rather than a third mode, so the model stays
 * two-valued and every window has concrete edges.
 *
 * Absolute stamps use `DD MM YYYY HH:MM` in the viewer's local time. That format
 * is deliberately explicit: it has none of the DD/MM vs MM/DD ambiguity a
 * slash-separated date carries.
 */

export const STAMP_EXAMPLE = "03 07 2026 09:30";
export const STAMP_HINT = "DD MM YYYY HH:MM";

const STAMP_RE = /^(\d{1,2})\s+(\d{1,2})\s+(\d{4})\s+(\d{1,2}):(\d{2})$/;

export type TimeframeMode = "relative" | "absolute";
export type RelativeUnit = "m" | "h" | "d";

export interface RelativeUnitSpec {
    id: RelativeUnit;
    /** plural label for the unit select */
    label: string;
    minutes: number;
}

export const RELATIVE_UNITS: RelativeUnitSpec[] = [
    { id: "m", label: "minutes", minutes: 1 },
    { id: "h", label: "hours", minutes: 60 },
    { id: "d", label: "days", minutes: 60 * 24 },
];

export function relativeUnit(id: string | null | undefined): RelativeUnitSpec {
    return RELATIVE_UNITS.find((u) => u.id === id) ?? RELATIVE_UNITS[2];
}

/**
 * Toolbar quick ranges, following the CloudWatch set. These are the one-click
 * buttons; anything else is reachable through the Custom popover.
 */
export const QUICK_RANGES: {
    id: string;
    label: string;
    relative: { amount: number; unit: RelativeUnit };
}[] = [
    { id: "1h", label: "1h", relative: { amount: 1, unit: "h" } },
    { id: "3h", label: "3h", relative: { amount: 3, unit: "h" } },
    { id: "12h", label: "12h", relative: { amount: 12, unit: "h" } },
    { id: "1d", label: "1d", relative: { amount: 1, unit: "d" } },
    { id: "3d", label: "3d", relative: { amount: 3, unit: "d" } },
    { id: "1w", label: "1w", relative: { amount: 7, unit: "d" } },
];

/**
 * Common relative presets offered inside the Custom popover's Relative tab,
 * mirroring CloudWatch's list. Kept separate from QUICK_RANGES: these are a
 * menu, those are always-visible buttons.
 */
export const RELATIVE_PRESETS: { label: string; amount: number; unit: RelativeUnit }[] = [
    { label: "1 minute", amount: 1, unit: "m" },
    { label: "5 minutes", amount: 5, unit: "m" },
    { label: "15 minutes", amount: 15, unit: "m" },
    { label: "30 minutes", amount: 30, unit: "m" },
    { label: "1 hour", amount: 1, unit: "h" },
    { label: "3 hours", amount: 3, unit: "h" },
    { label: "12 hours", amount: 12, unit: "h" },
    { label: "1 day", amount: 1, unit: "d" },
    { label: "3 days", amount: 3, unit: "d" },
    { label: "1 week", amount: 7, unit: "d" },
    { label: "30 days", amount: 30, unit: "d" },
    { label: "90 days", amount: 90, unit: "d" },
];

/**
 * Legacy `interval` values from before the relative/absolute split. Kept so old
 * bookmarks and the API's interval param keep resolving.
 */
export const LEGACY_INTERVALS: Record<string, { amount: number; unit: RelativeUnit }> = {
    "60m": { amount: 60, unit: "m" },
    "6h": { amount: 6, unit: "h" },
    "1h": { amount: 1, unit: "h" },
    "3h": { amount: 3, unit: "h" },
    "12h": { amount: 12, unit: "h" },
    "1d": { amount: 1, unit: "d" },
    "3d": { amount: 3, unit: "d" },
    "1w": { amount: 7, unit: "d" },
    "7d": { amount: 7, unit: "d" },
    "30d": { amount: 30, unit: "d" },
    "90d": { amount: 90, unit: "d" },
};

export const DEFAULT_RELATIVE = { amount: 7, unit: "d" as RelativeUnit };

export const MIN_WINDOW_MINUTES = 2;
export const MAX_WINDOW_MINUTES = MAX_RETENTION_DAYS * 24 * 60;

export interface Timeframe {
    mode: TimeframeMode;
    start: Date;
    end: Date;
    /** window length in minutes; drives which bucket sizes are offered */
    minutes: number;
    /** echoed relative selection, present in relative mode */
    last?: { amount: number; unit: RelativeUnit };
    /** echoed absolute stamps, present in absolute mode */
    from?: string;
    to?: string;
    /** set when the request was rejected and a fallback was used */
    error?: string;
}

/** Parses a `DD MM YYYY HH:MM` stamp as local time. Returns null if invalid. */
export function parseStamp(raw: string): Date | null {
    const m = STAMP_RE.exec(raw.trim());
    if (!m) return null;

    const [, dd, mm, yyyy, hh, min] = m;
    const day = Number(dd);
    const month = Number(mm);
    const year = Number(yyyy);
    const hour = Number(hh);
    const minute = Number(min);

    if (month < 1 || month > 12) return null;
    if (day < 1 || day > 31) return null;
    if (hour > 23 || minute > 59) return null;

    const date = new Date(year, month - 1, day, hour, minute, 0, 0);

    // rejects impossible dates that Date would silently roll over (e.g. 31 02)
    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    return date;
}

/** Formats an instant as `DD MM YYYY HH:MM` in local time. */
export function formatStamp(date: Date): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return (
        `${p(date.getDate())} ${p(date.getMonth() + 1)} ${date.getFullYear()} ` +
        `${p(date.getHours())}:${p(date.getMinutes())}`
    );
}

/**
 * Formats an instant for an `<input type="datetime-local">` value, which needs
 * `YYYY-MM-DDTHH:mm` in local time. The input renders the browser's native
 * calendar, so this is what the absolute picker binds to; the canonical
 * `DD MM YYYY HH:MM` form is still what goes in the URL and the window label.
 */
export function toDateTimeLocal(date: Date): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return (
        `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}` +
        `T${p(date.getHours())}:${p(date.getMinutes())}`
    );
}

/**
 * Parses either a `datetime-local` value or a `DD MM YYYY HH:MM` stamp.
 *
 * Both are accepted because a browser without datetime-local support degrades
 * the field to a plain text box, where a viewer would type the documented stamp
 * format instead.
 */
export function parseDateTimeInput(raw: string): Date | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const iso = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(trimmed);
    if (iso) {
        const [, y, mo, d, h, mi] = iso;
        const date = new Date(
            Number(y),
            Number(mo) - 1,
            Number(d),
            Number(h),
            Number(mi),
            0,
            0,
        );
        return isNaN(date.getTime()) ? null : date;
    }

    return parseStamp(trimmed);
}

/** Shared window validation, so the picker and the server agree on the message. */
export function validateWindow(start: Date, end: Date): string | null {
    const minutes = Math.round((end.getTime() - start.getTime()) / 60000);

    if (minutes <= 0) return "The end must be after the start.";
    if (minutes < MIN_WINDOW_MINUTES) {
        return `Pick a window of at least ${MIN_WINDOW_MINUTES} minutes.`;
    }
    if (minutes > MAX_WINDOW_MINUTES) {
        return `Windows longer than ${MAX_RETENTION_DAYS} days are not retained.`;
    }
    return null;
}

export function validateRelative(amount: number, unit: RelativeUnit): string | null {
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount < 1) {
        return "Enter a whole number of 1 or more.";
    }
    const minutes = amount * relativeUnit(unit).minutes;
    if (minutes > MAX_WINDOW_MINUTES) {
        return `Windows longer than ${MAX_RETENTION_DAYS} days are not retained.`;
    }
    return null;
}

export interface TimeframeRequest {
    /** relative amount, e.g. "45" */
    last?: string | null;
    /** relative unit: m | h | d */
    unit?: string | null;
    /** absolute start stamp */
    from?: string | null;
    /** absolute end stamp */
    to?: string | null;
    /** legacy preset param, still honoured so old links keep working */
    interval?: string | null;
}

/**
 * Resolves the window to query.
 *
 * Precedence: absolute (from+to) > relative (last+unit) > legacy interval >
 * default. A rejected request never silently charts a different window -- it
 * falls back and reports `error` so the UI can say why.
 *
 * `now` is injectable so callers (and tests) get a stable window across the
 * several queries a single page render performs.
 */
export function resolveTimeframe(
    req: TimeframeRequest,
    now: Date = new Date(),
): Timeframe {
    const relative = (
        amount: number,
        unit: RelativeUnit,
        error?: string,
    ): Timeframe => {
        const minutes = amount * relativeUnit(unit).minutes;
        return {
            mode: "relative",
            start: new Date(now.getTime() - minutes * 60_000),
            end: now,
            minutes,
            last: { amount, unit },
            error,
        };
    };

    const fallback = (error?: string) =>
        relative(DEFAULT_RELATIVE.amount, DEFAULT_RELATIVE.unit, error);

    // 1. absolute wins
    if (req.from || req.to) {
        if (!req.from || !req.to) {
            return fallback(`Give both a start and an end (${STAMP_HINT}).`);
        }
        const start = parseStamp(req.from);
        const end = parseStamp(req.to);
        if (!start || !end) {
            return fallback(`Use ${STAMP_HINT}, for example ${STAMP_EXAMPLE}.`);
        }
        const invalid = validateWindow(start, end);
        if (invalid) return fallback(invalid);

        return {
            mode: "absolute",
            start,
            end,
            minutes: Math.round((end.getTime() - start.getTime()) / 60000),
            from: formatStamp(start),
            to: formatStamp(end),
        };
    }

    // 2. composable relative
    if (req.last) {
        const amount = Number(req.last);
        const unit = relativeUnit(req.unit).id;
        const invalid = validateRelative(amount, unit);
        if (invalid) return fallback(invalid);
        return relative(amount, unit);
    }

    // 3. legacy preset, mapped onto the two-mode model
    if (req.interval) {
        const legacy = LEGACY_INTERVALS[req.interval];
        if (legacy) return relative(legacy.amount, legacy.unit);

        if (req.interval === "today") {
            const start = new Date(now);
            start.setHours(0, 0, 0, 0);
            return {
                mode: "absolute",
                start,
                end: now,
                minutes: Math.round((now.getTime() - start.getTime()) / 60000),
                from: formatStamp(start),
                to: formatStamp(now),
            };
        }
        if (req.interval === "yesterday") {
            const end = new Date(now);
            end.setHours(0, 0, 0, 0);
            const start = new Date(end.getTime() - 24 * 60 * 60_000);
            return {
                mode: "absolute",
                start,
                end,
                minutes: 24 * 60,
                from: formatStamp(start),
                to: formatStamp(end),
            };
        }
    }

    return fallback();
}

/** Convenience: resolve straight from a URL's search params. */
export function resolveTimeframeFromParams(
    params: URLSearchParams,
    now: Date = new Date(),
): Timeframe {
    return resolveTimeframe(
        {
            last: params.get("last"),
            unit: params.get("unit"),
            from: params.get("from"),
            to: params.get("to"),
            interval: params.get("interval"),
        },
        now,
    );
}
