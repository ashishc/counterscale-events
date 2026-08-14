/**
 * Analytics Engine retains raw data for 90 days.
 *
 * This lives in its own dependency-free module on purpose. It is needed by both
 * server code (the API) and client code (the timeframe picker), and importing it
 * from lib/api.ts pulled that module's transitive dependencies -- lib/auth.ts,
 * and through it jsonwebtoken and bcryptjs -- into the browser bundle, where
 * `process.version` and `require()` are undefined and the app failed to mount.
 *
 * Keep this file importable from anywhere: no imports, no side effects.
 */
export const MAX_RETENTION_DAYS = 90;
