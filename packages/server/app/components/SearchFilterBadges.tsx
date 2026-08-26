import React from "react";
import { Badge, CloseButton, Group, Text } from "@mantine/core";

import { SearchFilters } from "~/lib/types";

interface SearchFiltersProps {
    filters: SearchFilters;
    onFilterDelete: (key: keyof SearchFilters) => void;
}

/** "browserName" -> "Browser name", so a pill reads as English not as a field. */
function humanizeKey(key: string): string {
    const spaced = key
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/[_-]+/g, " ");
    return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/**
 * The active filters, each removable.
 *
 * These are the answer to "why am I looking at such a small number?", so they are
 * rendered as prominent light-accent pills rather than the previous solid-accent
 * blocks -- readable at a glance, but not competing with the metrics themselves.
 * Nothing renders when no filter is set, so the row costs no space when unused.
 */
const SearchFilterBadges: React.FC<SearchFiltersProps> = ({
    filters = {},
    onFilterDelete,
}) => {
    const entries = Object.entries(filters).filter(
        ([, value]) => value !== undefined && value !== "",
    );

    if (entries.length === 0) return null;

    return (
        <Group gap="xs">
            {entries.map(([key, value]) => (
                <Badge
                    key={key}
                    variant="light"
                    color="indigo"
                    size="lg"
                    radius="sm"
                    tt="none"
                    fw={500}
                    pr={4}
                    rightSection={
                        <CloseButton
                            size={16}
                            radius="sm"
                            variant="transparent"
                            // Names the filter it removes. Six identical "Remove
                            // filter" buttons are useless to a screen reader.
                            aria-label={`Remove ${humanizeKey(key)} filter`}
                            onClick={() =>
                                onFilterDelete(key as keyof SearchFilters)
                            }
                        />
                    }
                >
                    <Text span size="xs" c="dimmed" mr={4}>
                        {humanizeKey(key)}
                    </Text>
                    <Text span size="sm" inherit>
                        {String(value)}
                    </Text>
                </Badge>
            ))}
        </Group>
    );
};

export default SearchFilterBadges;
