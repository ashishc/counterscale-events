import React from "react";

import { ArrowLeft, ArrowRight } from "lucide-react";

interface PaginationButtonsProps {
    page: number;
    hasMore: boolean;
    handlePagination: (page: number) => void;
}

const PaginationButtons: React.FC<PaginationButtonsProps> = ({
    page,
    hasMore,
    handlePagination,
}) => {
    // NOTE: previously both buttons were always enabled and silently did nothing
    // at the ends of the range, and the "unavailable" state was a hardcoded
    // text-orange-300 -- too low-contrast on the light surface, and unthemed in
    // dark mode. Now the state is expressed with a real `disabled` attribute so
    // assistive tech and the cursor agree with the visuals.
    const buttonClass = (enabled: boolean) =>
        [
            "inline-flex items-center justify-center rounded-md",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            enabled
                ? "text-primary hover:bg-accent hover:cursor-pointer"
                : "text-muted-foreground/50 cursor-not-allowed",
        ].join(" ");

    return (
        <div className="p-2 pr-0 grid grid-cols-[auto,2rem,2rem] text-right">
            <div></div>
            <button
                type="button"
                disabled={page <= 1}
                aria-label="Previous page"
                onClick={() => {
                    if (page > 1) handlePagination(page - 1);
                }}
                className={buttonClass(page > 1)}
            >
                <ArrowLeft aria-hidden="true" />
            </button>
            <button
                type="button"
                disabled={!hasMore}
                aria-label="Next page"
                onClick={() => {
                    if (hasMore) handlePagination(page + 1);
                }}
                className={buttonClass(hasMore)}
            >
                <ArrowRight aria-hidden="true" />
            </button>
        </div>
    );
};

export default PaginationButtons;
