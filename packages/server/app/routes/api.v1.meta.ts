import type { LoaderFunctionArgs } from "react-router";

import {
    API_VERSION,
    DIMENSIONS,
    INTERVALS,
    MAX_RETENTION_DAYS,
    apiError,
    apiJson,
    requireApiAuth,
} from "~/lib/api";
import { BUCKETS, resolveBucket } from "~/lib/buckets";

/**
 * GET /api/v1/meta
 *
 * Self-describing capabilities document. An agent should call this first: it
 * lists the site ids that actually have data, which intervals exist, which
 * bucket sizes are legal per interval, and the caveats that change how results
 * must be interpreted (sampling, retention).
 */
export async function loader({ context, request }: LoaderFunctionArgs) {
    const unauthorized = await requireApiAuth(request, context.cloudflare.env);
    if (unauthorized) return unauthorized;

    const { analyticsEngine } = context;

    let sites: string[] = [];
    try {
        // absolute window ending NOW; the interval-string path floors its upper
        // bound to a bucket boundary and hides sites that only just started
        const now = new Date();
        const sitesByHits = await analyticsEngine.getSitesOrderedByHits({
            start: new Date(
                now.getTime() - MAX_RETENTION_DAYS * 24 * 60 * 60 * 1000,
            ),
            end: now,
        });
        sites = sitesByHits.map(([site]: [string, number]) => site);
    } catch (err) {
        console.error(err);
        return apiError("Failed to query Analytics Engine", 502);
    }

    // which bucket sizes survive the point-count guard, per interval
    const bucketsByInterval = Object.fromEntries(
        INTERVALS.map((interval) => [
            interval,
            {
                default: resolveBucket(interval, undefined).id,
                allowed: BUCKETS.filter(
                    (b) => resolveBucket(interval, b.id).id === b.id,
                ).map((b) => b.id),
            },
        ]),
    );

    return apiJson({
        version: API_VERSION,
        sites,
        intervals: INTERVALS,
        buckets: BUCKETS.map((b) => ({
            id: b.id,
            label: b.label,
            unit: b.unit,
            count: b.count,
            minutes: b.minutes,
        })),
        bucketsByInterval,
        dimensions: DIMENSIONS,
        endpoints: {
            "/api/v1/meta": "This document.",
            "/api/v1/stats":
                "Totals for a range: views, visitors, bounce rate. With eventName, the event count.",
            "/api/v1/events":
                "Custom event counts. Without eventName: top events. With eventName: its property payloads.",
            "/api/v1/timeseries":
                "Bucketed timeline. Without eventName: views/visitors/bounces per bucket. With eventName: that event's count per bucket.",
            "/api/v1/breakdown":
                "Top values for a dimension (path, referrer, country, ...).",
        },
        dataModel: {
            pageviewsAndEvents:
                "Pageviews and custom events share one dataset. A row is an event when eventName is non-empty, otherwise a pageview. Every endpoint reports pageviews by default; pass eventName to scope to a custom event.",
            eventFields:
                "An event carries a name, an optional JSON property payload, and an optional numeric value.",
            visitorsAndBounceUnderEventScope:
                "Event rows are recorded with newVisitor=0 and bounce=0, so visitors and bounceRate are ALWAYS 0 when eventName is set. Do not interpret those zeros as measurements.",
        },
        caveats: {
            sampling:
                "Analytics Engine samples at high volume. Counts are de-sampled sums (SUM(_sample_interval)), so they are unbiased estimates, not exact. Fine buckets on low-volume events can look quantized because one retained row contributes its whole sample interval.",
            retention: `Raw data is retained for ${MAX_RETENTION_DAYS} days. Older ranges return empty buckets, not an error.`,
            timezone:
                "Pass an IANA timezone (default Etc/UTC). Bucket boundaries are computed in that zone; returned timestamps are UTC.",
            secondGranularity:
                "Sub-minute buckets are not offered. The timestamp column is second-resolution, but sampling makes per-second counts misleading.",
        },
    });
}
