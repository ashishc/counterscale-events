import type { ServerClient } from "./client";
import { makeRequest } from "./request";
import type { ServerTrackEventOpts, ServerTrackPageviewOpts } from "./types";
import {
    getHostnameAndPath,
    getReferrer,
    getUtmParamsFromUrl,
    isLocalhostAddress,
    mergeUtmParams,
} from "../shared/utils";
import {
    buildCollectRequestParams,
    buildEventRequestParams,
} from "../shared/request";
import type { UtmParams } from "../shared/types";

function getUtmParamsFromOpts(opts: ServerTrackPageviewOpts): UtmParams {
    const utmParams: UtmParams = {};

    if (opts.utmSource) utmParams.us = opts.utmSource;
    if (opts.utmMedium) utmParams.um = opts.utmMedium;
    if (opts.utmCampaign) utmParams.uc = opts.utmCampaign;
    if (opts.utmTerm) utmParams.ut = opts.utmTerm;
    if (opts.utmContent) utmParams.uco = opts.utmContent;

    return utmParams;
}

/**
 * Records a custom event from a server/backend context.
 *
 * Unlike trackPageview, `url` is optional -- backend events (e.g.
 * "subscription_created") often have no page to attribute to.
 */
export async function trackEvent(
    client: ServerClient,
    eventName: string,
    opts: ServerTrackEventOpts = {},
) {
    if (!eventName) {
        throw new Error("eventName is required");
    }

    let hostname = opts.hostname ? `https://${opts.hostname}` : "";
    let path = "/";

    if (opts.url) {
        if (opts.url.startsWith("/")) {
            path = opts.url;
        } else {
            try {
                const parsed = getHostnameAndPath(opts.url);
                hostname = parsed.hostname;
                path = parsed.path;
            } catch {
                throw new Error(`Invalid URL: ${opts.url}`);
            }
        }
    }

    if (
        !client.reportOnLocalhost &&
        hostname &&
        isLocalhostAddress(new URL(hostname).hostname)
    ) {
        return;
    }

    const requestParams = buildEventRequestParams(
        client.siteId,
        hostname,
        path,
        eventName,
        opts.props,
        opts.value,
        client.platform,
    );

    await makeRequest(client.reporterUrl, requestParams, client.timeout);
}

export async function trackPageview(
    client: ServerClient,
    opts: ServerTrackPageviewOpts,
) {
    // Validate required parameters
    if (!opts.url) {
        throw new Error("url is required for server-side tracking");
    }

    let fullUrl: string;
    try {
        // If URL is relative, we need a hostname to make it absolute
        if (opts.url.startsWith("/")) {
            if (!opts.hostname) {
                throw new Error(
                    "hostname is required when tracking relative URLs",
                );
            }
            const protocol =
                opts.hostname.startsWith("localhost") ||
                opts.hostname.includes("127.0.0.1")
                    ? "http://"
                    : "https://";
            fullUrl = `${protocol}${opts.hostname}${opts.url}`;
        } else {
            fullUrl = opts.url;
        }

        // Validate URL format
        new URL(fullUrl);
    } catch (error) {
        // Re-throw hostname-specific errors
        if (
            error instanceof Error &&
            error.message.includes("hostname is required")
        ) {
            throw error;
        }
        throw new Error(`Invalid URL: ${opts.url}`);
    }

    const { hostname, path } = getHostnameAndPath(fullUrl);

    // Check localhost reporting setting
    if (
        !client.reportOnLocalhost &&
        isLocalhostAddress(new URL(fullUrl).hostname)
    ) {
        return;
    }

    const referrer = getReferrer(hostname, opts.referrer || "");

    // Get UTM params from URL first, then override with explicit opts
    const urlUtmParams = getUtmParamsFromUrl(fullUrl);
    const optsUtmParams = getUtmParamsFromOpts(opts);
    const utmParams = mergeUtmParams(urlUtmParams, optsUtmParams);

    // Server-side tracking defaults to hit type 1 (new visit)
    // since we don't have browser session tracking
    const requestParams = buildCollectRequestParams(
        client.siteId,
        hostname,
        path,
        referrer,
        utmParams,
        "1",
        client.platform,
    );

    await makeRequest(client.reporterUrl, requestParams, client.timeout);
}
