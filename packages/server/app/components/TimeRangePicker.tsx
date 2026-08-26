import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Group,
    NumberInput,
    Popover,
    Select,
    SimpleGrid,
    Stack,
    Tabs,
    Text,
    UnstyledButton,
} from "@mantine/core";
import { DateTimePicker } from "@mantine/dates";
import { ChevronDown } from "lucide-react";

import {
    formatStamp,
    MAX_WINDOW_MINUTES,
    parseDateTimeInput,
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
 * One toolbar row: quick-range buttons, a `Custom` popover with explicit
 * Relative / Absolute tabs, and the Period (bucket) select. Editing happens inside
 * the popover so the toolbar stays quiet while you are just reading the graph.
 *
 * Dismissal (outside click, Escape, focus return) is Mantine's Popover, replacing a
 * hand-rolled pair of document listeners. That is not merely less code: the manual
 * version bailed out when its ref was unattached and did not manage focus, so the
 * popover was reachable by keyboard but not escapable by it.
 */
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
    const [amount, setAmount] = useState<number | string>(last?.amount ?? 7);
    const [unit, setUnit] = useState<RelativeUnit>(last?.unit ?? "d");
    const [fromDate, setFromDate] = useState<Date | null>(null);
    const [toDate, setToDate] = useState<Date | null>(null);
    const [localError, setLocalError] = useState<string | null>(null);

    // Constrain the calendar to the retained window, so out-of-range dates are
    // unpickable rather than rejected after the fact.
    const now = new Date();
    const retentionMin = new Date(Date.now() - MAX_WINDOW_MINUTES * 60_000);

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
            setAmount(last.amount);
            setUnit(last.unit);
        }
        const seed = (stamp?: string, iso?: string) => {
            const d = stamp
                ? parseDateTimeInput(stamp)
                : iso
                  ? new Date(iso)
                  : null;
            return d && !isNaN(d.getTime()) ? d : null;
        };
        setFromDate(seed(from, windowStart));
        setToDate(seed(to, windowEnd));
    }, [open, last?.amount, last?.unit, from, to, windowStart, windowEnd]);

    function applyRelative(a: number, u: RelativeUnit) {
        const invalid = validateRelative(a, u);
        if (invalid) {
            setLocalError(invalid);
            return;
        }
        setLocalError(null);
        setOpen(false);
        onRelativeChange(a, u);
    }

    function applyAbsolute() {
        if (!fromDate || !toDate) {
            setLocalError("Pick a start and an end date.");
            return;
        }
        const invalid = validateWindow(fromDate, toDate);
        if (invalid) {
            setLocalError(invalid);
            return;
        }
        setLocalError(null);
        setOpen(false);
        onAbsoluteChange(formatStamp(fromDate), formatStamp(toDate));
    }

    const shownError = localError ?? error;

    return (
        <Stack gap={4} align="flex-end">
            <Group gap={4} wrap="wrap" justify="flex-end">
                {QUICK_RANGES.map((q) => {
                    const active = activeQuick?.id === q.id;
                    return (
                        <UnstyledButton
                            key={q.id}
                            aria-pressed={active}
                            data-active={active || undefined}
                            className="an-quick"
                            onClick={() =>
                                onRelativeChange(
                                    q.relative.amount,
                                    q.relative.unit,
                                )
                            }
                        >
                            {q.label}
                        </UnstyledButton>
                    );
                })}

                <Popover
                    opened={open}
                    onChange={setOpen}
                    position="bottom-end"
                    width={320}
                    shadow="md"
                    withinPortal
                    trapFocus
                    closeOnEscape
                    closeOnClickOutside
                >
                    <Popover.Target>
                        <UnstyledButton
                            aria-haspopup="dialog"
                            aria-expanded={open}
                            // Custom is the active state whenever no quick range
                            // matches, so the toolbar always shows exactly one
                            // selected option rather than none.
                            data-active={!activeQuick || undefined}
                            className="an-quick"
                            onClick={() => {
                                setTab(mode);
                                setOpen((v) => !v);
                            }}
                        >
                            <Group gap={4} wrap="nowrap">
                                Custom
                                <ChevronDown size={13} aria-hidden="true" />
                            </Group>
                        </UnstyledButton>
                    </Popover.Target>

                    <Popover.Dropdown>
                        <Tabs
                            value={tab}
                            onChange={(v) => setTab(v as TimeframeMode)}
                        >
                            <Tabs.List mb="sm">
                                <Tabs.Tab value="relative">Relative</Tabs.Tab>
                                <Tabs.Tab value="absolute">Absolute</Tabs.Tab>
                            </Tabs.List>

                            <Tabs.Panel value="relative">
                                <Stack gap="sm">
                                    <Group gap="xs" align="flex-end" wrap="nowrap">
                                        <NumberInput
                                            min={1}
                                            value={amount}
                                            onChange={setAmount}
                                            aria-label="Amount of time"
                                            w={80}
                                            size="sm"
                                            hideControls
                                        />
                                        <Select
                                            value={unit}
                                            onChange={(v) =>
                                                v && setUnit(v as RelativeUnit)
                                            }
                                            data={RELATIVE_UNITS.map((u) => ({
                                                value: u.id,
                                                label: u.label,
                                            }))}
                                            aria-label="Unit of time"
                                            size="sm"
                                            flex={1}
                                            allowDeselect={false}
                                            comboboxProps={{ withinPortal: false }}
                                        />
                                        <Button
                                            size="sm"
                                            onClick={() =>
                                                applyRelative(
                                                    Number(amount),
                                                    unit,
                                                )
                                            }
                                        >
                                            Apply
                                        </Button>
                                    </Group>

                                    <SimpleGrid
                                        cols={3}
                                        spacing={2}
                                        className="an-presets"
                                    >
                                        {RELATIVE_PRESETS.map((p) => (
                                            <UnstyledButton
                                                key={p.label}
                                                className="an-preset"
                                                onClick={() =>
                                                    applyRelative(
                                                        p.amount,
                                                        p.unit,
                                                    )
                                                }
                                            >
                                                {p.label}
                                            </UnstyledButton>
                                        ))}
                                    </SimpleGrid>
                                </Stack>
                            </Tabs.Panel>

                            <Tabs.Panel value="absolute">
                                <Stack gap="sm">
                                    {/* A real calendar, not <input
                                        type="datetime-local">, whose rendering and
                                        keyboard behaviour differ per browser and
                                        which cannot show the retention limit. */}
                                    <DateTimePicker
                                        label="From"
                                        aria-label="From date and time"
                                        value={fromDate}
                                        onChange={(v) =>
                                            setFromDate(v ? new Date(v) : null)
                                        }
                                        minDate={retentionMin}
                                        maxDate={now}
                                        size="sm"
                                        popoverProps={{ withinPortal: false }}
                                    />
                                    <DateTimePicker
                                        label="To"
                                        aria-label="To date and time"
                                        value={toDate}
                                        onChange={(v) =>
                                            setToDate(v ? new Date(v) : null)
                                        }
                                        minDate={fromDate ?? retentionMin}
                                        maxDate={now}
                                        size="sm"
                                        popoverProps={{ withinPortal: false }}
                                    />
                                    <Group justify="flex-end" gap="xs">
                                        <Button
                                            variant="default"
                                            size="sm"
                                            onClick={() => setOpen(false)}
                                        >
                                            Cancel
                                        </Button>
                                        <Button size="sm" onClick={applyAbsolute}>
                                            Apply
                                        </Button>
                                    </Group>
                                </Stack>
                            </Tabs.Panel>
                        </Tabs>

                        {shownError && (
                            <Alert
                                role="alert"
                                color="red"
                                variant="light"
                                mt="sm"
                                p="xs"
                            >
                                <Text size="xs">{shownError}</Text>
                            </Alert>
                        )}
                    </Popover.Dropdown>
                </Popover>

                <Select
                    value={bucketId ?? ""}
                    onChange={(v) => v && onBucketChange(v)}
                    data={buckets.map((b) => ({ value: b.id, label: b.label }))}
                    aria-label="Period"
                    placeholder="Period"
                    size="xs"
                    w={120}
                    ml="xs"
                    allowDeselect={false}
                />
            </Group>

            {windowLabel && (
                <Text size="xs" c="dimmed" ff="monospace">
                    {windowLabel}
                </Text>
            )}
            {shownError && !open && (
                <Text role="alert" size="xs" c="red">
                    {shownError}
                </Text>
            )}
        </Stack>
    );
}
