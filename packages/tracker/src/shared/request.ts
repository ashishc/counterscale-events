import type { CollectRequestParams, EventProps, UtmParams } from "./types";
import { queryParamStringify } from "./utils";

/**
 * Builds collect params for a custom event.
 *
 * NOTE: deliberately does NOT set `ht` (hit type). Custom events must stay out
 * of the visit/bounce state machine -- see the isEvent branch in the server's
 * collectRequestHandler.
 */
export function buildEventRequestParams(
    siteId: string,
    hostname: string,
    path: string,
    eventName: string,
    props?: EventProps,
    value?: number,
    platform?: string,
): CollectRequestParams {
    const params: CollectRequestParams = {
        p: path,
        h: hostname,
        r: "",
        sid: siteId,
        e: eventName,
    };

    if (platform) {
        params.pf = platform;
    }

    if (props && Object.keys(props).length > 0) {
        params.ep = JSON.stringify(props);
    }

    if (typeof value === "number" && isFinite(value)) {
        params.ev = String(value);
    }

    return params;
}

export function buildCollectRequestParams(
    siteId: string,
    hostname: string,
    path: string,
    referrer: string,
    utmParams: UtmParams = {},
    hitType?: string,
    platform?: string,
): CollectRequestParams {
    const params: CollectRequestParams = {
        p: path,
        h: hostname,
        r: referrer,
        sid: siteId,
    };

    if (platform) {
        params.pf = platform;
    }

    if (hitType) {
        params.ht = hitType;
    }

    Object.assign(params, utmParams);

    return params;
}

export function buildCollectUrl(
    baseUrl: string,
    params: CollectRequestParams,
    filterEmpty = false,
): string {
    return baseUrl + queryParamStringify(params, filterEmpty);
}
