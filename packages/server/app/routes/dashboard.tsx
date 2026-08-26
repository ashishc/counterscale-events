import {
    Alert,
    Box,
    Button,
    Card,
    Code,
    Group,
    List,
    Select,
    SimpleGrid,
    Stack,
    Tabs,
    Text,
    Title,
} from "@mantine/core";
import { AlertTriangle } from "lucide-react";

import { useMemo } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import {
    isRouteErrorResponse,
    redirect,
    useLoaderData,
    useNavigation,
    useRouteError,
    useSearchParams,
} from "react-router";

import { ReferrerCard } from "./resources.referrer";
import { PathsCard } from "./resources.paths";
import { EventsCard } from "./resources.events";
import { BrowserCard } from "./resources.browser";
import { BrowserVersionCard } from "./resources.browserversion";
import { CountryCard } from "./resources.country";
import { DeviceCard } from "./resources.device";
import { PlatformCard } from "./resources.platform";
import { UtmSourceCard } from "./resources.utm-source";
import { UtmMediumCard } from "./resources.utm-medium";
import { UtmCampaignCard } from "./resources.utm-campaign";
import { UtmTermCard } from "./resources.utm-term";
import { UtmContentCard } from "./resources.utm-content";

import {
    getFiltersFromSearchParams,
    getIntervalType,
    getUserTimezone,
} from "~/lib/utils";
import { SearchFilters } from "~/lib/types";
import SearchFilterBadges from "~/components/SearchFilterBadges";
import TimeRangePicker from "~/components/TimeRangePicker";
import {
    TimeframeParamsProvider,
    timeframeParamsFor,
} from "~/lib/timeframe-context";
import { resolveTimeframeFromParams, formatStamp } from "~/lib/timeframe";
import { allowedBucketsForMinutes, resolveBucketForMinutes } from "~/lib/buckets";
import { TimeSeriesCard } from "./resources.timeseries";
import { StatsCard } from "./resources.stats";
import { requireAuth } from "~/lib/auth";

export const meta: MetaFunction = () => {
    return [
        { title: "Analite: Web Analytics" },
        { name: "description", content: "Analite: Web Analytics" },
    ];
};

const MAX_RETENTION_DAYS = 90;

export const loader = async ({ context, request }: LoaderFunctionArgs) => {
    await requireAuth(request, context.cloudflare.env);

    // NOTE: probably duped from getLoadContext / need to de-duplicate
    if (!context.cloudflare?.env?.CF_ACCOUNT_ID) {
        throw new Response("Missing credentials: CF_ACCOUNT_ID is not set.", {
            status: 501,
        });
    }
    if (!context.cloudflare?.env?.CF_BEARER_TOKEN) {
        throw new Response("Missing credentials: CF_BEARER_TOKEN is not set.", {
            status: 501,
        });
    }
    const { analyticsEngine } = context;

    const url = new URL(request.url);

    let interval;
    try {
        interval = url.searchParams.get("interval") || "7d";
    } catch {
        interval = "7d";
    }

    // if no siteId is set, redirect to the site with the most hits
    // during the default interval (e.g. 7d)
    if (url.searchParams.has("site") === false) {
        const sitesByHits =
            await analyticsEngine.getSitesOrderedByHits(interval);

        // if at least one result
        const redirectSite = sitesByHits[0]?.[0] || "";
        const redirectUrl = new URL(request.url);
        redirectUrl.searchParams.set("site", redirectSite);
        throw redirect(redirectUrl.toString());
    }

    const siteId = url.searchParams.get("site") || "";
    const actualSiteId = siteId === "@unknown" ? "" : siteId;

    const filters = getFiltersFromSearchParams(url.searchParams);

    // initiate requests to AE in parallel

    // sites by hits: This is to populate the "sites" dropdown. We query the full retention
    //                period (90 days) so that any site that has been active in the past 90 days
    //                will show up in the dropdown.
    const sitesByHits = analyticsEngine.getSitesOrderedByHits(
        `${MAX_RETENTION_DAYS}d`,
    );

    const timeframe = resolveTimeframeFromParams(url.searchParams);
    const bucket = resolveBucketForMinutes(
        timeframe.minutes,
        url.searchParams.get("bucket") || undefined,
    );
    const points = Math.max(1, Math.round(timeframe.minutes / bucket.minutes));

    const intervalType = getIntervalType(interval);

    // await all requests to AE then return the results

    let out;
    try {
        out = {
            siteId: actualSiteId,
            // De-duplicated defensively. GROUP BY siteId should never repeat a
            // value, but the site list feeds a <Select>, and Mantine throws on
            // duplicate option values -- turning a surprising row into a blank
            // 500 page for the whole dashboard. A Set is cheaper than that risk.
            sites: Array.from(
                new Set(
                    (await sitesByHits).map(
                        ([site, _]: [string, number]) => site,
                    ),
                ),
            ),
            intervalType,
            interval,
            filters,
            // resolved timeframe: the whole page queries this one window
            timeframe: {
                mode: timeframe.mode,
                last: timeframe.last,
                from: timeframe.from,
                to: timeframe.to,
                start: timeframe.start.toISOString(),
                end: timeframe.end.toISOString(),
                minutes: timeframe.minutes,
                error: timeframe.error,
                label: `${formatStamp(timeframe.start)} \u2192 ${formatStamp(timeframe.end)} \u00b7 ${timeframe.minutes} min \u00b7 ${points} points`,
            },
            buckets: allowedBucketsForMinutes(timeframe.minutes),
            bucketId: bucket.id,
        };
    } catch (err) {
        console.error(err);
        throw new Error("Failed to fetch data from Analytics Engine");
    }

    return out;
};

export default function Dashboard() {
    const [, setSearchParams] = useSearchParams();

    const data = useLoaderData<typeof loader>();
    const navigation = useNavigation();
    const loading = navigation.state === "loading";

    function changeSite(site: string) {
        // intentionally not updating prev params; don't want search
        // filters (e.g. referrer, path) to persist

        // TODO: might revisit if this is considered unexpected behavior
        setSearchParams({
            site,
            interval: data.interval,
        });
    }

    const handleFilterChange = (filters: SearchFilters) => {
        setSearchParams((prev) => {
            for (const key in filters) {
                if (Object.hasOwnProperty.call(filters, key)) {
                    prev.set(
                        key,
                        filters[key as keyof SearchFilters] as string,
                    );
                }
            }
            return prev;
        });
    };

    // Relative and absolute are mutually exclusive, so each handler clears the
    // other's params. `bucket` is cleared too: a unit legal for the old window
    // may be illegal for the new one, and the server would silently substitute.
    const handleRelativeChange = (amount: number, unit: string) => {
        setSearchParams((prev) => {
            prev.set("last", String(amount));
            prev.set("unit", unit);
            prev.delete("from");
            prev.delete("to");
            prev.delete("interval");
            prev.delete("bucket");
            return prev;
        });
    };

    const handleAbsoluteChange = (from: string, to: string) => {
        setSearchParams((prev) => {
            prev.set("from", from);
            prev.set("to", to);
            prev.delete("last");
            prev.delete("unit");
            prev.delete("interval");
            prev.delete("bucket");
            return prev;
        });
    };

    const handleBucketChange = (bucketId: string) => {
        setSearchParams((prev) => {
            prev.set("bucket", bucketId);
            return prev;
        });
    };

    const handleFilterDelete = (key: string) => {
        setSearchParams((prev) => {
            prev.delete(key);
            return prev;
        });
    };

    const userTimezone = getUserTimezone();

    // Defensive: an older/stale loader payload without `timeframe` would
    // otherwise throw during render and blank the entire dashboard.
    const timeframe = data.timeframe ?? {
        mode: "relative" as const,
        last: { amount: 7, unit: "d" as const },
        from: undefined,
        to: undefined,
        start: undefined,
        end: undefined,
        minutes: 7 * 24 * 60,
        error: undefined,
        label: undefined,
    };

    // Every card fetches independently, so the chosen window has to reach each
    // of them or they silently query the default one.
    //
    // MUST be memoized: cards list this object in their fetch effect's deps, and a
    // fresh identity each render would refetch on every render, forever.
    const timeframeParams = useMemo(
        () => timeframeParamsFor(timeframe),
        [
            timeframe.mode,
            timeframe.from,
            timeframe.to,
            timeframe.last?.amount,
            timeframe.last?.unit,
        ],
    );

    /**
     * Breakdown cards, grouped into tabs rather than stacked.
     *
     * WHY TABS. The previous layout was fifteen equal-weight cards in one column,
     * so "how is my site doing?" and "which UTM term converted?" had identical
     * prominence and answering the first meant scrolling past the second. Grouping
     * pushes the long tail one click away and leaves the top of the page to the
     * numbers that actually describe status.
     *
     * The panels are mounted lazily via keepMounted={false}: each card fetches on
     * mount, so mounting all fifteen would fire fifteen Analytics Engine queries to
     * render four visible cards.
     */
    const cardProps = {
        siteId: data.siteId,
        interval: data.interval,
        filters: data.filters,
        onFilterChange: handleFilterChange,
        timezone: userTimezone,
    };

    return (
        <TimeframeParamsProvider value={timeframeParams}>
            <Stack gap="md">
                {/* ---- toolbar: what am I looking at, and over what window ---- */}
                <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
                    <Select
                        value={data.siteId || "@unknown"}
                        onChange={(site) => site && changeSite(site)}
                        // SelectItem explodes on an empty string value, so coerce
                        data={data.sites.map((siteId: string) => ({
                            value: siteId || "@unknown",
                            label: siteId || "(unknown)",
                        }))}
                        aria-label="Site"
                        placeholder="Select a site"
                        searchable={data.sites.length > 8}
                        allowDeselect={false}
                        w={220}
                    />

                    <TimeRangePicker
                        mode={timeframe.mode}
                        last={timeframe.last}
                        from={timeframe.from}
                        to={timeframe.to}
                        windowStart={timeframe.start}
                        windowEnd={timeframe.end}
                        windowLabel={timeframe.label}
                        buckets={data.buckets ?? []}
                        bucketId={data.bucketId}
                        error={timeframe.error}
                        onRelativeChange={handleRelativeChange}
                        onAbsoluteChange={handleAbsoluteChange}
                        onBucketChange={handleBucketChange}
                    />
                </Group>

                <SearchFilterBadges
                    filters={data.filters}
                    onFilterDelete={handleFilterDelete}
                />

                {/* ---- status: the headline numbers, then the shape over time ---- */}
                <Box opacity={loading ? 0.65 : 1} style={{ transition: "opacity 150ms" }}>
                    <Stack gap="md">
                        <StatsCard
                            siteId={data.siteId}
                            interval={data.interval}
                            filters={data.filters}
                            timezone={userTimezone}
                        />

                        <TimeSeriesCard
                            siteId={data.siteId}
                            interval={data.interval}
                            filters={data.filters}
                            timezone={userTimezone}
                            bucket={data.bucketId}
                        />

                        {/* ---- detail: everything else, one click away ---- */}
                        <Tabs defaultValue="pages" keepMounted={false}>
                            <Tabs.List>
                                <Tabs.Tab value="pages">Pages</Tabs.Tab>
                                <Tabs.Tab value="sources">Sources</Tabs.Tab>
                                <Tabs.Tab value="events">Events</Tabs.Tab>
                                <Tabs.Tab value="tech">Tech</Tabs.Tab>
                                <Tabs.Tab value="campaigns">Campaigns</Tabs.Tab>
                            </Tabs.List>

                            <Tabs.Panel value="pages" pt="md">
                                <PathsCard {...cardProps} />
                            </Tabs.Panel>

                            <Tabs.Panel value="sources" pt="md">
                                <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                                    <ReferrerCard {...cardProps} />
                                    <CountryCard {...cardProps} />
                                </SimpleGrid>
                            </Tabs.Panel>

                            <Tabs.Panel value="events" pt="md">
                                <EventsCard {...cardProps} />
                            </Tabs.Panel>

                            <Tabs.Panel value="tech" pt="md">
                                <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
                                    {/* Drilling into a browser swaps this card for
                                        its versions, rather than adding a second
                                        near-identical card beside it. */}
                                    {data.filters?.browserName ? (
                                        <BrowserVersionCard {...cardProps} />
                                    ) : (
                                        <BrowserCard {...cardProps} />
                                    )}
                                    <DeviceCard {...cardProps} />
                                    <PlatformCard {...cardProps} />
                                </SimpleGrid>
                            </Tabs.Panel>

                            <Tabs.Panel value="campaigns" pt="md">
                                <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
                                    <UtmSourceCard {...cardProps} />
                                    <UtmMediumCard {...cardProps} />
                                    <UtmCampaignCard {...cardProps} />
                                    <UtmTermCard {...cardProps} />
                                    <UtmContentCard {...cardProps} />
                                </SimpleGrid>
                            </Tabs.Panel>
                        </Tabs>
                    </Stack>
                </Box>
            </Stack>
        </TimeframeParamsProvider>
    );
}

export function ErrorBoundary() {
    const error = useRouteError();
    const [searchParams] = useSearchParams();

    const siteId = searchParams.get("site");
    const interval = searchParams.get("interval") || "7d";

    let errorInfo = {
        title: "Dashboard Error",
        message: "An unexpected error occurred while loading the dashboard.",
        suggestion:
            "Please try refreshing the page or contact support if the issue persists.",
        actionable: true,
        showRetry: true,
        showContext: true,
    };

    if (isRouteErrorResponse(error)) {
        switch (error.status) {
            case 501:
                if (error.data?.includes("CF_ACCOUNT_ID")) {
                    errorInfo = {
                        title: "Configuration Error",
                        message: "Missing Cloudflare Account ID configuration.",
                        suggestion:
                            "Please ensure CF_ACCOUNT_ID is properly configured in your environment variables.",
                        actionable: false,
                        showRetry: false,
                        showContext: false,
                    };
                } else if (error.data?.includes("CF_BEARER_TOKEN")) {
                    errorInfo = {
                        title: "Configuration Error",
                        message:
                            "Missing Cloudflare Bearer Token configuration.",
                        suggestion:
                            "Please ensure CF_BEARER_TOKEN is properly configured in your environment variables.",
                        actionable: false,
                        showRetry: false,
                        showContext: false,
                    };
                } else {
                    errorInfo = {
                        title: `Configuration Error (${error.status})`,
                        message:
                            error.data || "Server configuration is incomplete.",
                        suggestion:
                            "Please check your Cloudflare Analytics Engine configuration.",
                        actionable: false,
                        showRetry: false,
                        showContext: false,
                    };
                }
                break;
            case 500:
                errorInfo = {
                    title: "Server Error",
                    message: "The server encountered an internal error.",
                    suggestion:
                        "This is likely a temporary issue. Please try again in a few moments.",
                    actionable: true,
                    showRetry: true,
                    showContext: true,
                };
                break;
            default:
                errorInfo = {
                    title: `Error ${error.status}`,
                    message:
                        error.data ||
                        error.statusText ||
                        "An HTTP error occurred.",
                    suggestion:
                        "Please try refreshing the page or contact support if the issue persists.",
                    actionable: true,
                    showRetry: true,
                    showContext: true,
                };
        }
    } else if (error instanceof Error) {
        if (error.message?.includes("Analytics Engine")) {
            errorInfo = {
                title: "Analytics Engine Error",
                message: "Failed to connect to Cloudflare Analytics Engine.",
                suggestion:
                    "This could be due to network issues or Analytics Engine being temporarily unavailable. Please try again in a few moments.",
                actionable: true,
                showRetry: true,
                showContext: true,
            };
        } else if (error.message?.includes("Authentication")) {
            errorInfo = {
                title: "Authentication Error",
                message: error.message,
                suggestion:
                    "Please check your credentials and try logging in again.",
                actionable: true,
                showRetry: false,
                showContext: false,
            };
        } else if (error.message?.includes("Invalid interval")) {
            errorInfo = {
                title: "Invalid Time Range",
                message: "The selected time interval is not supported.",
                suggestion:
                    "Please select a different time range from the dropdown.",
                actionable: true,
                showRetry: false,
                showContext: true,
            };
        } else {
            errorInfo = {
                title: "Application Error",
                message:
                    error.message ||
                    "An unexpected application error occurred.",
                suggestion:
                    "Please try refreshing the page or contact support if the issue persists.",
                actionable: true,
                showRetry: true,
                showContext: true,
            };
        }
    }

    const handleRetry = () => {
        window.location.reload();
    };

    const handleGoHome = () => {
        window.location.href = "/dashboard";
    };

    console.error("Dashboard Error:", error);

    return (
        <Group justify="center" py="xl">
            <Card maw={640} w="100%" p="lg">
                <Stack gap="md">
                    <Group gap="sm" wrap="nowrap" align="flex-start">
                        <AlertTriangle
                            size={22}
                            aria-hidden="true"
                            color="var(--mantine-color-orange-6)"
                            style={{ flexShrink: 0, marginTop: 2 }}
                        />
                        <Stack gap={4}>
                            <Title order={2}>{errorInfo.title}</Title>
                            <Text c="dimmed">{errorInfo.message}</Text>
                        </Stack>
                    </Group>

                    {/* The suggestion is the actionable part, so it gets the
                        callout rather than being a third paragraph of grey text. */}
                    <Alert variant="light" color="blue" title="Suggestion">
                        <Text size="sm">{errorInfo.suggestion}</Text>
                    </Alert>

                    {errorInfo.showContext && (siteId || interval !== "7d") && (
                        <Alert variant="default" title="When the error occurred">
                            <List size="sm" spacing={4}>
                                {siteId && (
                                    <List.Item>
                                        Site: <Code>{siteId}</Code>
                                    </List.Item>
                                )}
                                <List.Item>
                                    Time range: <Code>{interval}</Code>
                                </List.Item>
                            </List>
                        </Alert>
                    )}

                    {errorInfo.actionable && (
                        <Group gap="xs" grow>
                            {errorInfo.showRetry && (
                                <Button onClick={handleRetry}>Try Again</Button>
                            )}
                            <Button variant="default" onClick={handleGoHome}>
                                Back to Dashboard
                            </Button>
                        </Group>
                    )}
                </Stack>
            </Card>
        </Group>
    );
}
