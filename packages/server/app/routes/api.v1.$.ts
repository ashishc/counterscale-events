import type { LoaderFunctionArgs } from "react-router";

import { apiError } from "~/lib/api";

/**
 * Catch-all for unknown /api/v1/* paths.
 *
 * Without this, an unknown API path falls through to the app-wide splat route,
 * which renders an HTML "404" page with HTTP **200**. A machine caller would then
 * try to JSON.parse a page of markup and get a confusing syntax error instead of
 * "you used the wrong path". Answer in the same JSON error shape as every other
 * endpoint, with a real 404.
 */
export async function loader({ request }: LoaderFunctionArgs) {
    const url = new URL(request.url);

    return apiError(`Unknown endpoint: ${url.pathname}`, 404, {
        endpoints: [
            "/api/v1/meta",
            "/api/v1/stats",
            "/api/v1/timeseries",
            "/api/v1/events",
            "/api/v1/breakdown",
        ],
        hint: "GET /api/v1/meta describes every endpoint and its parameters.",
    });
}
