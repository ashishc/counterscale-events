import { ExternalLink } from "lucide-react";
import { Anchor, Box, Group, Table, Text, UnstyledButton } from "@mantine/core";


type CountByProperty = [string, string, string?][];

function calculateCountPercentages(countByProperty: CountByProperty) {
    const totalCount = countByProperty.reduce(
        (sum, row) => sum + parseInt(row[1]),
        0,
    );

    return countByProperty.map((row) => {
        const count = parseInt(row[1]);
        // Guard the empty/zero case: 0/0 is NaN, and `width: NaN%` makes the bar
        // vanish silently rather than reading as "no share".
        const percentage = totalCount > 0 ? (count / totalCount) * 100 : 0;
        return percentage;
    });
}

export default function TableCard({
    countByProperty,
    columnHeaders,
    onClick,
    labelFormatter,
    valueFormatter,
}: {
    countByProperty: CountByProperty;
    columnHeaders: string[];
    onClick?: (key: string) => void;
    labelFormatter?: (label: string) => string;
    /**
     * Formats the numeric cells. Optional, and most callers omit it, so the
     * default below is the plain compact count.
     *
     * WHY IT EXISTS. The default is
     * `Intl.NumberFormat(compact).format(parseInt(value, 10))`, which is right for
     * counts and destructive for measurements: `parseInt` throws away the
     * fraction, so a p50 of 0.85 renders as "0", and compact notation turns
     * 12,345 ms into "12K". Both are silent -- the cell still looks like a number.
     * Cards showing a statistic rather than a count must supply their own.
     */
    valueFormatter?: (raw: string) => string;
}) {
    const barPercentages = calculateCountPercentages(countByProperty);

    const countFormatter = Intl.NumberFormat("en", { notation: "compact" });
    const formatValue = (raw: string) =>
        valueFormatter
            ? valueFormatter(raw)
            : countFormatter.format(parseInt(raw, 10));

    const headers = columnHeaders || [];

    return (
        <Table
            className="an-table"
            verticalSpacing={6}
            horizontalSpacing="sm"
            highlightOnHover
        >
            <Table.Thead>
                <Table.Tr>
                    {headers.map((header, index) => (
                        <Table.Th
                            key={header}
                            // Only the first column is a label; the rest are
                            // numbers and read far faster right-aligned.
                            ta={index === 0 ? "left" : "right"}
                            w={index === 0 ? undefined : 90}
                        >
                            <Text size="xs" c="dimmed" fw={600} tt="uppercase">
                                {header}
                            </Text>
                        </Table.Th>
                    ))}
                </Table.Tr>
            </Table.Thead>

            <Table.Tbody>
                {(countByProperty || []).map((item, index) => {
                    const desc = item[0];

                    // the description can be either a single string (that is both
                    // the key and the label), or a tuple of [key, label]
                    const [key, label] = Array.isArray(desc)
                        ? [desc[0], desc[1] || "(unknown)"]
                        : [desc, desc || "(unknown)"];

                    const formattedLabel =
                        labelFormatter && typeof label === "string"
                            ? labelFormatter(label)
                            : label;

                    const isUrl =
                        typeof label === "string" && /^https?:\/\//.test(label);

                    return (
                        <Table.Tr key={key}>
                            <Table.Td className="an-label-cell">
                                {/* The share bar is a BACKGROUND layer, not a
                                    table cell. Previously it was a saturated
                                    fill that competed with the text sitting on
                                    top of it; as a recessive tint it still
                                    encodes share but the label stays the most
                                    legible thing in the row. It is aria-hidden
                                    because the number beside it is the
                                    accessible representation of the same value. */}
                                <Box
                                    aria-hidden="true"
                                    className="an-bar"
                                    style={{ width: `${barPercentages[index]}%` }}
                                />
                                <Group
                                    gap={6}
                                    wrap="nowrap"
                                    className="an-label-content"
                                >
                                    {isUrl && (
                                        <img
                                            src={`/favicon?url=${encodeURIComponent(label)}`}
                                            alt=""
                                            width={16}
                                            height={16}
                                            className="an-favicon"
                                            onError={(e) => {
                                                (
                                                    e.target as HTMLImageElement
                                                ).style.display = "none";
                                            }}
                                        />
                                    )}

                                    {onClick ? (
                                        <UnstyledButton
                                            onClick={() =>
                                                onClick(key as string)
                                            }
                                            className="an-label-button"
                                            title={String(formattedLabel)}
                                        >
                                            {formattedLabel}
                                        </UnstyledButton>
                                    ) : (
                                        <Text
                                            size="sm"
                                            truncate
                                            title={String(formattedLabel)}
                                        >
                                            {formattedLabel}
                                        </Text>
                                    )}

                                    {isUrl && (
                                        <Anchor
                                            href={label}
                                            target="_blank"
                                            rel="noreferrer"
                                            aria-hidden="true"
                                            tabIndex={-1}
                                            c="dimmed"
                                            display="flex"
                                        >
                                            <ExternalLink size={13} />
                                        </Anchor>
                                    )}
                                </Group>
                            </Table.Td>

                            <Table.Td ta="right" w={90}>
                                <Text size="sm" ff="monospace">
                                    {formatValue(item[1])}
                                </Text>
                            </Table.Td>

                            {item.length > 2 && item[2] !== undefined && (
                                <Table.Td ta="right" w={90}>
                                    {/* The trailing column is a count in every
                                        caller, including the sample size beside
                                        a statistic -- so it keeps the compact
                                        count formatting, not the value
                                        formatter. */}
                                    <Text size="sm" ff="monospace" c="dimmed">
                                        {countFormatter.format(
                                            parseInt(item[2], 10),
                                        )}
                                    </Text>
                                </Table.Td>
                            )}
                        </Table.Tr>
                    );
                })}
            </Table.Tbody>
        </Table>
    );
}
