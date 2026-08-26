export type CollectRequestParams = {
    p: string; // path
    h: string; // host
    r: string; // referrer
    sid: string; // siteId
    ht?: string; // hit type
    pf?: string; // platform: web | android | macos | ios | windows | linux | extension
    e?: string; // custom event name (absent/empty means pageview)
    ep?: string; // custom event properties, JSON-encoded
    ev?: string; // custom event numeric value
    [key: string]: string | undefined; // Allow additional string properties
} & UtmParams;

/** Arbitrary properties attached to a custom event. */
export type EventProps = Record<string, string | number | boolean>;

export type UtmParams = {
    us?: string; // utm_source
    um?: string; // utm_medium
    uc?: string; // utm_campaign
    ut?: string; // utm_term
    uco?: string; // utm_content
};

export type HostnameAndPath = {
    hostname: string;
    path: string;
};

export type BaseClientConfig = {
    siteId: string;
    reporterUrl: string;
    reportOnLocalhost?: boolean;
    /**
     * Which surface this build runs on: "web", "android", "macos", "extension"...
     * Recorded as a first-class dimension so one deployment can serve several
     * apps and still tell them apart. Auto-detected when omitted.
     */
    platform?: string;
};

export type CacheResponse = {
    ht: number; // Number of hits in the current session (hit type)
};
