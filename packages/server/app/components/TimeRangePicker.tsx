import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "~/components/ui/select";
import { Button } from "~/components/ui/button";
import {
    formatStamp,
    MAX_WINDOW_MINUTES,
    parseDateTimeInput,
    toDateTimeLocal,
    QUICK_RANGES,
    RELATIVE_PRESETS,
    RELATIVE_UNITS,
    validateRelative,
    validateWindow,
    type RelativeUnit,
    type TimeframeMode,
} from "~/lib/timeframe";
import { type BucketSpec } from "~/lib/buckets";

/**
 * CloudWatch-style time range control.
 *
 * Collapsed to a single toolbar row: quick-range buttons, a `Custom` popover, and
 * the Period (bucket) select. Editing happens inside the popover, which has
 * explicit Relative / Absolute tabs -- so the two modes are discoverable and the
 * toolbar stays quiet when you are just reading the graph.
 */

const btn =
    "h-8 px-2.5 text-sm rounded-md border transition-colors whitespace-nowrap";
const btnIdle = "border-transparent text-muted-foreground hover:bg-accent";
const btnActive = "border-primary bg-primary/10 text-primary font-medium";

const inputClass =
    "h-9 px-2 rounded-md border-2 bg-background text-foreground tabular-nums " +
    "placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 " +
    "focus-visible:outline-offset-2 focus-visible:outline-ring";

export default function TimeRangePicker({
    mode,
    last,
    from,
    to,
    windowStart,
    windowEnd,
    windowLabel,
    buckets,
    bucketId,
    error,
    onRelativeChange,
    onAbsoluteChange,
    onBucketChange,
}: {
    mode: TimeframeMode;
    last?: { amount: number; unit: RelativeUnit };
    from?: string;
    to?: string;
    windowStart?: string;
    windowEnd?: string;
    windowLabel?: string;
    buckets: BucketSpec[];
    bucketId?: string;
    error?: string;
    onRelativeChange: (amount: number, unit: RelativeUnit) => void;
    onAbsoluteChange: (from: string, to: string) => void;
    onBucketChange: (bucketId: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<TimeframeMode>(mode);
    const [amountText, setAmountText] = useState(String(last?.amount ?? 7));
    const [unit, setUnit] = useState<RelativeUnit>(last?.unit ?? "d");
    const [fromText, setFromText] = useState(from ?? "");
    const [toText, setToText] = useState(to ?? "");
    const [localError, setLocalError] = useState<string | null>(null);
    const popoverRef = useRef<HTMLDivElement>(null);

    // Constrain the calendar to the retained window, so out-of-range dates are
    // unpickable rather than rejected after the fact.
    const nowLocal = toDateTimeLocal(new Date());
    const retentionMin = toDateTimeLocal(
        new Date(Date.now() - MAX_WINDOW_MINUTES * 60_000),
    );

    const activeQuick =
        mode === "relative"
            ? QUICK_RANGES.find(
                  (q) =>
                      q.relative.amount === last?.amount &&
                      q.relative.unit === last?.unit,
              )
            : undefined;

    // Seed the form from the window on screen, so opening Custom continues from
    // what is displayed rather than an empty form.
    useEffect(() => {
        // Only reseed while closed -- otherwise a re-render mid-edit would
        // overwrite what the viewer is typing.
        if (open) return;
        if (last) {
            setAmountText(String(last.amount));
            setUnit(last.unit);
        }
        // datetime-local needs YYYY-MM-DDTHH:mm; seed it from whichever window
        // is on screen so the calendar opens on the current view
        const seed = (stamp: string | undefined, iso: string | undefined) => {
            const d = stamp ? parseDateTimeInput(stamp) : iso ? new Date(iso) : null;
            return d && !isNaN(d.getTime()) ? toDateTimeLocal(d) : "";
        };
        setFromText(seed(from, windowStart));
        setToText(seed(to, windowEnd));
    }, [open, last?.amount, last?.unit, from, to, windowStart, windowEnd]);

    // dismiss on outside click / Escape, like a native popover
    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            const root = popoverRef.current;
            // If the ref is not attached, closing on every click would make the
            // popover unusable -- prefer leaving it open over that.
            if (!root) return;
            if (!root.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    function applyRelative(amount: number, u: RelativeUnit) {
        const invalid = validateRelative(amount, u);
        if (invalid) {
            setLocalError(invalid);
            return;
        }
        setLocalError(null);
        setOpen(false);
        onRelativeChange(amount, u);
    }

    function applyAbsolute() {
        const start = parseDateTimeInput(fromText);
        const end = parseDateTimeInput(toText);
        if (!start || !end) {
            setLocalError("Pick a start and an end date.");
            return;
        }
        const invalid = validateWindow(start, end);
        if (invalid) {
            setLocalError(invalid);
            return;
        }
        setLocalError(null);
        setOpen(false);
        onAbsoluteChange(formatStamp(start), formatStamp(end));
    }

    const shownError = localError ?? error;

    return (
        <div
            ref={popoverRef}
            className="relative flex flex-col gap-1 items-stretch sm:items-end"
        >
            <div className="flex items-center gap-1 flex-wrap justify-end">
                {/* quick ranges */}
                {QUICK_RANGES.map((q) => (
                    <button
                        key={q.id}
                        type="button"
                        aria-pressed={activeQuick?.id === q.id}
                        onClick={() =>
                            onRelativeChange(q.relative.amount, q.relative.unit)
                        }
                        className={`${btn} ${activeQuick?.id === q.id ? btnActive : btnIdle}`}
                    >
                        {q.label}
                    </button>
                ))}

                {/* custom popover */}
                <>
                    <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-expanded={open}
                        onClick={() => {
                            setTab(mode);
                            setOpen((v) => !v);
                        }}
                        className={`${btn} flex items-center gap-1 ${
                            !activeQuick ? btnActive : btnIdle
                        }`}
                    >
                        <span>Custom</span>
                        <ChevronDown size={14} aria-hidden="true" />
                    </button>

                    {open && (
                        <div
                            role="dialog"
                            aria-label="Custom time range"
                            className={
                                // On mobile the toolbar wraps, so the trigger is
                                // not at the right edge and a right-anchored box
                                // would hang off-screen. Below sm this is a
                                // full-width panel in normal flow instead.
                                "z-50 mt-1 w-full rounded-md border-2 bg-card p-3 shadow-lg text-left " +
                                "sm:absolute sm:right-0 sm:top-9 sm:w-80"
                            }
                        >
                            {/* tabs */}
                            <div
                                role="tablist"
                                aria-label="Range mode"
                                className="flex gap-1 mb-3 border-b"
                            >
                                {(["relative", "absolute"] as const).map((t) => (
                                    <button
                                        key={t}
                                        role="tab"
                                        aria-selected={tab === t}
                                        onClick={() => setTab(t)}
                                        className={`px-3 h-9 text-sm capitalize border-b-2 -mb-0.5 ${
                                            tab === t
                                                ? "border-primary text-primary font-medium"
                                                : "border-transparent text-muted-foreground hover:text-foreground"
                                        }`}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>

                            {tab === "relative" ? (
                                <div className="flex flex-col gap-3">
                                    <div className="flex items-center gap-2">
                                        <input
                                            type="number"
                                            min={1}
                                            value={amountText}
                                            onChange={(e) =>
                                                setAmountText(e.target.value)
                                            }
                                            onKeyDown={(e) =>
                                                e.key === "Enter" &&
                                                applyRelative(
                                                    Number(amountText),
                                                    unit,
                                                )
                                            }
                                            aria-label="Amount of time"
                                            className={`${inputClass} w-20`}
                                        />
                                        <select
                                            value={unit}
                                            onChange={(e) =>
                                                setUnit(
                                                    e.target
                                                        .value as RelativeUnit,
                                                )
                                            }
                                            aria-label="Unit of time"
                                            className={`${inputClass} flex-1`}
                                        >
                                            {RELATIVE_UNITS.map((u) => (
                                                <option key={u.id} value={u.id}>
                                                    {u.label}
                                                </option>
                                            ))}
                                        </select>
                                        <Button
                                            type="button"
                                            onClick={() =>
                                                applyRelative(
                                                    Number(amountText),
                                                    unit,
                                                )
                                            }
                                        >
                                            Apply
                                        </Button>
                                    </div>

                                    <div className="grid grid-cols-3 gap-1 max-h-40 overflow-y-auto">
                                        {RELATIVE_PRESETS.map((p) => (
                                            <button
                                                key={p.label}
                                                type="button"
                                                onClick={() =>
                                                    applyRelative(
                                                        p.amount,
                                                        p.unit,
                                                    )
                                                }
                                                className="h-8 px-2 text-xs rounded-md text-muted-foreground hover:bg-accent hover:text-foreground text-left truncate"
                                            >
                                                {p.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-2">
                                    <label className="text-xs text-muted-foreground">
                                        From
                                        <input
                                            type="datetime-local"
                                            value={fromText}
                                            min={retentionMin}
                                            max={nowLocal}
                                            onChange={(e) =>
                                                setFromText(e.target.value)
                                            }
                                            onKeyDown={(e) =>
                                                e.key === "Enter" &&
                                                applyAbsolute()
                                            }
                                            aria-label="From date and time"
                                            className={`${inputClass} w-full mt-1`}
                                        />
                                    </label>
                                    <label className="text-xs text-muted-foreground">
                                        To
                                        <input
                                            type="datetime-local"
                                            value={toText}
                                            min={fromText || retentionMin}
                                            max={nowLocal}
                                            onChange={(e) =>
                                                setToText(e.target.value)
                                            }
                                            onKeyDown={(e) =>
                                                e.key === "Enter" &&
                                                applyAbsolute()
                                            }
                                            aria-label="To date and time"
                                            className={`${inputClass} w-full mt-1`}
                                        />
                                    </label>
                                    <div className="flex justify-end gap-2 mt-1">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            onClick={() => setOpen(false)}
                                        >
                                            Cancel
                                        </Button>
                                        <Button
                                            type="button"
                                            onClick={applyAbsolute}
                                        >
                                            Apply
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {shownError && (
                                <p
                                    role="alert"
                                    className="text-sm text-destructive mt-2"
                                >
                                    {shownError}
                                </p>
                            )}
                        </div>
                    )}
                </>

                {/* period (bucket) */}
                <span className="text-sm text-muted-foreground ml-2">
                    Period
                </span>
                <div className="w-32">
                    <Select
                        value={bucketId ?? ""}
                        onValueChange={onBucketChange}
                    >
                        <SelectTrigger aria-label="Period">
                            <SelectValue placeholder="Period" />
                        </SelectTrigger>
                        <SelectContent>
                            {buckets.map((b) => (
                                <SelectItem key={b.id} value={b.id}>
                                    {b.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {windowLabel && (
                <span className="text-xs text-muted-foreground tabular-nums">
                    {windowLabel}
                </span>
            )}
            {shownError && !open && (
                <p role="alert" className="text-sm text-destructive">
                    {shownError}
                </p>
            )}
        </div>
    );
}
