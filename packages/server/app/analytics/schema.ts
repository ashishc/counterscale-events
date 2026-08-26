export type ColumnMappingToType<
    T extends (typeof ColumnMappings)[keyof typeof ColumnMappings],
> = T extends `blob${number}`
    ? string
    : T extends `double${number}`
      ? number
      : never;

/**
 * This maps logical column names to the actual column names in the data store.
 */

export const ColumnMappings = {
    /**
     * blobs
     */
    host: "blob1",
    userAgent: "blob2",
    path: "blob3",
    country: "blob4",
    referrer: "blob5",
    browserName: "blob6",
    deviceModel: "blob7",
    siteId: "blob8",
    browserVersion: "blob9",
    deviceType: "blob10",
    utmSource: "blob11",
    utmMedium: "blob12",
    utmCampaign: "blob13",
    utmTerm: "blob14",
    utmContent: "blob15",

    // custom event name, e.g. "playback_started". Empty string ("") means this
    // record is a pageview, which is how pageviews and events are told apart.
    eventName: "blob16",

    // arbitrary event properties, JSON-encoded, e.g. {"voice":"ryan"}
    eventProps: "blob17",

    // which surface the hit came from: "web", "android", "macos", "extension".
    // A first-class dimension rather than an event property, so pageviews can be
    // split by platform too and one deployment can serve several apps.
    platform: "blob18",

    /**
     * doubles
     */

    // this record is a new visitor (every 24h)
    newVisitor: "double1",

    // this record is a new session (resets after 30m inactivity)
    newSession: "double2",

    // this record is the bounce value
    bounce: "double3",

    // optional numeric value attached to a custom event, e.g. duration in ms
    eventValue: "double4",
} as const;

// Analytics Engine caps combined blobs at 16KB per data point, so event strings
// are length-capped.
export const MAX_EVENT_NAME_LENGTH = 128;
export const MAX_EVENT_PROPS_LENGTH = 1024;
export const MAX_PLATFORM_LENGTH = 32;

/**
 * Event names are the ONLY event field interpolated into SQL (see eventScopeSql
 * and eventsOnlySql). The Analytics Engine SQL API has no parameterized queries,
 * and its docs do not specify a string-literal escape syntax -- neither \' nor
 * '' is documented -- so rather than guess at an escape scheme we guarantee a
 * quote can never reach the query layer. Event names are developer-chosen
 * identifiers, so this costs nothing in practice.
 *
 * Event PROPS are deliberately not sanitized this way: they are never
 * interpolated, so they are stored verbatim and stay valid JSON.
 */
export function sanitizeEventName(value: string): string {
    return value.replace(/['"\\]/g, "").slice(0, MAX_EVENT_NAME_LENGTH);
}

/**
 * Platform is interpolated into SQL by filtersToSql, so it gets the same
 * quote-stripping treatment as event names, with a shorter cap -- these are
 * short identifiers, not free text.
 */
export function sanitizePlatform(value: string): string {
    return value.replace(/['"\\]/g, "").slice(0, MAX_PLATFORM_LENGTH);
}

/**
 * SQL predicate that scopes a query to pageviews only (i.e. excludes custom
 * events), or to a single named event if an eventName filter is active.
 *
 * IMPORTANT: every query that counts rows must include this, otherwise custom
 * events inflate pageview/view counts. See getCounts, getViewsGroupedByInterval, etc.
 */
export function eventScopeSql(eventName?: string) {
    if (!eventName) {
        return `AND ${ColumnMappings.eventName} = ''`;
    }
    return `AND ${ColumnMappings.eventName} = '${sanitizeEventName(eventName)}'`;
}
