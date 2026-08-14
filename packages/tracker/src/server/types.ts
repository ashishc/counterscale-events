import type { BaseClientConfig } from "../shared/types";

export type ServerClientOpts = BaseClientConfig & {
    userAgent?: string;
    timeout?: number;
};

export type ServerTrackEventOpts = {
    /** Optional page URL to attribute the event to. */
    url?: string;
    /** Used when `url` is absent or relative. */
    hostname?: string;
    props?: import("../shared/types").EventProps;
    value?: number;
};

export type ServerTrackPageviewOpts = {
    url: string;
    referrer?: string;
    hostname?: string;
    userAgent?: string;
    ip?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmTerm?: string;
    utmContent?: string;
};
