export interface SearchFilters {
    path?: string;
    referrer?: string;
    deviceModel?: string;
    deviceType?: string;
    country?: string;
    browserName?: string;
    browserVersion?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmTerm?: string;
    utmContent?: string;
    // scopes the dashboard to a single custom event instead of pageviews
    eventName?: string;
    /** which app reported the hit: web | android | macos | extension */
    platform?: string;
}

export interface User {
    authenticated: boolean;
}
