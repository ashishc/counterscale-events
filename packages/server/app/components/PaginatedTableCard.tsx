import { useEffect, useState } from "react";
import { Box, Card, Group, LoadingOverlay, Stack, Text } from "@mantine/core";

import TableCard from "~/components/TableCard";
import PaginationButtons from "./PaginationButtons";
import { SearchFilters } from "~/lib/types";
import { useTimeframeParams } from "~/lib/timeframe-context";

interface PaginatedTableCardProps {
    siteId: string;
    interval: string;
    dataFetcher: any;
    columnHeaders: string[];
    filters?: SearchFilters;
    loaderUrl: string;
    onClick?: (key: string) => void;
    timezone?: string;
    labelFormatter?: (label: string) => string;
    valueFormatter?: (raw: string) => string;
    /** Title shown above the table. */
    title?: string;
    /**
     * Rendered immediately after the title, e.g. an info button. Kept separate from
     * `title` so the title stays a plain string inside <Text> -- a <Group> nested in
     * Mantine's <p> would be invalid HTML.
     */
    titleAction?: React.ReactNode;
    /** Controls rendered in the card header, e.g. the Events aggregation switcher. */
    headerAction?: React.ReactNode;
    /**
     * Extra loader params beyond site/interval/timezone/filters/page. Kept separate
     * from `filters` on purpose: `filters` is the dashboard's shared cross-card
     * filter state, and a card-local view setting does not belong in it.
     */
    extraParams?: Record<string, string>;
    /**
     * Shown instead of the table when there are no rows. Without it an empty result
     * renders as an empty card, which reads as a broken card rather than as "there
     * is nothing here" -- and those need different reactions from the reader.
     */
    emptyMessage?: React.ReactNode;
}

const PaginatedTableCard = ({
    siteId,
    interval,
    dataFetcher,
    columnHeaders,
    filters,
    loaderUrl,
    onClick,
    timezone,
    labelFormatter,
    valueFormatter,
    title,
    titleAction,
    headerAction,
    extraParams,
    emptyMessage,
}: PaginatedTableCardProps) => {
    const countsByProperty = dataFetcher.data?.countsByProperty || [];
    const [page, setPage] = useState(1);
    // without these the loader resolves the default window, not the chosen one
    const timeframeParams = useTimeframeParams();
    // serialized so an unmemoized provider value cannot cause a refetch loop
    const timeframeKey = JSON.stringify(timeframeParams);
    const extraParamsKey = JSON.stringify(extraParams ?? {});

    useEffect(() => {
        const params = {
            site: siteId,
            interval,
            timezone,
            ...timeframeParams,
            ...filters,
            ...extraParams,
            page,
        };

        dataFetcher.submit(params, {
            method: "get",
            action: loaderUrl,
        });
        // NOTE: dataFetcher is intentionally omitted from the useEffect dependency array
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        loaderUrl,
        siteId,
        interval,
        filters,
        timezone,
        page,
        timeframeKey,
        // Serialized for the same reason as timeframeKey: an object literal from the
        // parent is a new identity every render and would refetch in a loop.
        extraParamsKey,
    ]);

    function handlePagination(page: number) {
        setPage(page);
    }

    const hasMore = countsByProperty.length === 10;
    const loading = dataFetcher.state === "loading";
    const isEmpty = countsByProperty.length === 0;

    return (
        <Card p={0} h="100%" pos="relative">
            {/* An overlay rather than dimming the whole card to 60% opacity: the
                previous approach faded the numbers themselves, so a stale value
                looked like a low-confidence value. Here the numbers stay crisp and
                a neutral scrim says "fetching". */}
            <LoadingOverlay
                visible={loading}
                zIndex={2}
                overlayProps={{ blur: 0, backgroundOpacity: 0.35 }}
                loaderProps={{ size: "sm", type: "dots" }}
            />

            {(title || headerAction) && (
                <Stack gap={6} px="sm" pt="sm" pb={4}>
                    {title && (
                        <Group gap={6} wrap="nowrap">
                            <Text fw={600} size="sm">
                                {title}
                            </Text>
                            {titleAction}
                        </Group>
                    )}
                    {headerAction}
                </Stack>
            )}

            {isEmpty && emptyMessage ? (
                // Rendered in place of the table, not under it: an empty table with
                // headers still looks like data that failed to load.
                <Box px="sm" py="xl">
                    <Text size="sm" c="dimmed">
                        {emptyMessage}
                    </Text>
                </Box>
            ) : (
                <TableCard
                    countByProperty={countsByProperty}
                    columnHeaders={columnHeaders}
                    onClick={onClick}
                    labelFormatter={labelFormatter}
                    valueFormatter={valueFormatter}
                />
            )}

            {/* Hidden entirely when there is only one page, so a card with three
                rows does not carry two permanently-dead arrows. */}
            {(page > 1 || hasMore) && (
                <PaginationButtons
                    page={page}
                    hasMore={hasMore}
                    handlePagination={handlePagination}
                />
            )}
        </Card>
    );
};

export default PaginatedTableCard;
