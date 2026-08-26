import React from "react";
import { ActionIcon, Group } from "@mantine/core";
import { ArrowLeft, ArrowRight } from "lucide-react";

interface PaginationButtonsProps {
    page: number;
    hasMore: boolean;
    handlePagination: (page: number) => void;
}

/**
 * Prev/next for a cursor-less table.
 *
 * There is no page count, deliberately: Analytics Engine has no OFFSET and no
 * total, so the loader over-selects and slices. "Has a next page" is all that can
 * honestly be known, which rules out Mantine's numbered <Pagination>.
 *
 * Unavailable directions are really `disabled`, not merely greyed -- so the cursor,
 * keyboard focus order and assistive tech agree with what the eye is told.
 */
const PaginationButtons: React.FC<PaginationButtonsProps> = ({
    page,
    hasMore,
    handlePagination,
}) => {
    return (
        <Group justify="flex-end" gap={4} px="sm" py={6}>
            <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                disabled={page <= 1}
                aria-label="Previous page"
                onClick={() => page > 1 && handlePagination(page - 1)}
            >
                <ArrowLeft size={15} aria-hidden="true" />
            </ActionIcon>
            <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                disabled={!hasMore}
                aria-label="Next page"
                onClick={() => hasMore && handlePagination(page + 1)}
            >
                <ArrowRight size={15} aria-hidden="true" />
            </ActionIcon>
        </Group>
    );
};

export default PaginationButtons;
