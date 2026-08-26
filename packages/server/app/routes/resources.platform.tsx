import { useFetcher } from "react-router";

import type { LoaderFunctionArgs } from "react-router";

import {
    getFiltersFromSearchParams,
    paramsFromUrl,
} from "~/lib/utils";
import PaginatedTableCard from "~/components/PaginatedTableCard";
import { SearchFilters } from "~/lib/types";
import { requireAuth } from "~/lib/auth";
import { resolveTimeframeFromParams } from "~/lib/timeframe";

/**
 * Breakdown by platform -- which app a hit came from (web, android, macos,
 * extension). One deployment can serve several surfaces, and this is what keeps
 * them distinguishable in a single dashboard.
 */
export async function loader({ context, request }: LoaderFunctionArgs) {
    await requireAuth(request, context.cloudflare.env);
    const { analyticsEngine } = context;

    const { site, page = 1 } = paramsFromUrl(request.url);

    const url = new URL(request.url);
    const tz = url.searchParams.get("timezone") || "UTC";
    const filters = getFiltersFromSearchParams(url.searchParams);
    const { start, end } = resolveTimeframeFromParams(url.searchParams);

    return {
        countsByProperty: await analyticsEngine.getCountByPlatform(
            site,
            { start, end },
            tz,
            filters,
            Number(page),
        ),
        page: Number(page),
    };
}

export const PlatformCard = ({
    siteId,
    interval,
    filters,
    onFilterChange,
    timezone,
}: {
    siteId: string;
    interval: string;
    filters: SearchFilters;
    onFilterChange: (filters: SearchFilters) => void;
    timezone: string;
}) => {
    return (
        <PaginatedTableCard
            siteId={siteId}
            interval={interval}
            columnHeaders={["Platform", "Visitors", "Views"]}
            dataFetcher={useFetcher<typeof loader>()}
            filters={filters}
            loaderUrl="/resources/platform"
            onClick={(platform) => onFilterChange({ ...filters, platform })}
            timezone={timezone}
            labelFormatter={(label) => label || "(unspecified)"}
        />
    );
};
