import { useFetcher } from "react-router";

import type { LoaderFunctionArgs } from "react-router";

import { getFiltersFromSearchParams, paramsFromUrl } from "~/lib/utils";
import { resolveTimeframeFromParams } from "~/lib/timeframe";
import PaginatedTableCard from "~/components/PaginatedTableCard";
import { SearchFilters } from "~/lib/types";

export async function loader({ context, request }: LoaderFunctionArgs) {
    const { analyticsEngine } = context;

    const { site, page = 1 } = paramsFromUrl(request.url);
    const url = new URL(request.url);
    const tz = url.searchParams.get("timezone") || "UTC";
    const filters = getFiltersFromSearchParams(url.searchParams);
    // absolute window shared by every card on the page
    const { start, end } = resolveTimeframeFromParams(url.searchParams);

    return {
        countsByProperty: await analyticsEngine.getCountByUtmMedium(
            site,
            { start, end },
            tz,
            filters,
            Number(page),
        ),
        page: Number(page),
    };
}

export const UtmMediumCard = ({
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
            columnHeaders={["UTM Medium", "Visitors"]}
            dataFetcher={useFetcher<typeof loader>()}
            loaderUrl="/resources/utm-medium"
            filters={filters}
            onClick={(utmMedium) => onFilterChange({ ...filters, utmMedium })}
            timezone={timezone}
        />
    );
};
