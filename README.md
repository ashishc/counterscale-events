# Analite

Self-hosted, cookieless web analytics with **custom event tracking** and a
**machine-readable API for AI agents**. Runs entirely on Cloudflare Workers.

Live at **[app.analite.dev](https://app.analite.dev)**.

> Analite is a fork of [Counterscale](https://github.com/benvinegar/counterscale)
> by Ben Vinegar (MIT). Upstream's copyright notice is retained in
> [LICENSE](LICENSE). What this fork adds is listed below.

---

## What it does

- **Pageviews and visitors**, cookieless — no consent banner needed, no cross-site
  identifiers, no per-user profiles.
- **Custom events** with JSON properties and an optional numeric value, e.g.
  `playback_started {voice: "ryan"} 820`.
- **A timeline you can actually interrogate** — relative (`last N minutes/hours/days`)
  or absolute (calendar from/to), at 1m / 5m / 30m / 1h / 1d granularity.
- **A JSON API for agents** at `/api/v1`, documented in [AGENTS.md](AGENTS.md).
- **Light and dark themes**, following your OS by default.

### What it deliberately cannot do

Not limitations to work around — they are consequences of the storage model, and
worth knowing before you pick this tool:

| | Why |
|---|---|
| Per-user journeys, funnels | No stable user identifier exists. Visitor counts come from a cookieless daily heuristic. |
| Retention cohorts | Same reason: requires identity across days. |
| Anything older than 90 days | Analytics Engine retention. Not extendable. |
| Exact counts | Analytics Engine samples under load. Every number is an estimate. |
| Joins across datasets | Analytics Engine supports neither `JOIN` nor `UNION`. |

---

## Adding it to a site

```html
<script
    id="analite-script"
    data-site-id="your-site-id"
    src="https://app.analite.dev/tracker.js"
></script>
```

Pageviews are then tracked automatically, including client-side route changes.

### Custom events

```js
window.analite.trackEvent("playback_started", {
    props: { voice: "ryan", fmt: "epub" },
    value: 820, // optional number, e.g. time-to-first-audio in ms
});
```

Or via the npm package:

```js
import * as Analite from "@analite/tracker";

Analite.init({
    siteId: "your-site-id",
    reporterUrl: "https://app.analite.dev/collect",
});

Analite.trackEvent("book_opened", { props: { fmt: "pdf" } });
```

Server-side, where there is often no page to attribute to:

```js
import * as Analite from "@analite/tracker/server";

await Analite.trackEvent("subscription_created", { value: 4900 });
```

### Rules that matter

- **Name events `snake_case`, past tense, and keep them stable.** Names are a
  grouping key; renaming splits your history in two.
- **Keep names low-cardinality.** Never put an id, URL, or user input in the
  event *name* — put it in `props`.
- **Props are grouped as opaque strings.** `{"a":1,"b":2}` and `{"b":2,"a":1}`
  count as different payloads, so emit keys in a stable order.
- **Budget your writes.** The Workers free tier allows 100k data points/day
  **account-wide**. One event per user action is fine; a progress ping every few
  seconds will exhaust it.
- **Never send PII.** Props are stored verbatim and readable by anyone with
  dashboard access.

---

## The API

Five endpoints under `/api/v1`, JSON-only including errors. Authenticate with
`Authorization: Bearer <CF_API_TOKEN>`.

| Endpoint | Returns |
|---|---|
| `/api/v1/meta` | capabilities: sites, intervals, legal buckets per range, caveats |
| `/api/v1/stats` | totals over a window |
| `/api/v1/timeseries` | a dense bucketed series |
| `/api/v1/events` | top events, or one event's property payloads |
| `/api/v1/breakdown` | top values for a dimension |

```bash
curl -H "Authorization: Bearer $CF_API_TOKEN" \
  "https://app.analite.dev/api/v1/events?site=your-site-id&interval=7d"
```

Call `/api/v1/meta` first — it is self-describing and tells you which bucket
sizes are legal for each range. Full reference, including the data model and the
traps, is in **[AGENTS.md](AGENTS.md)**.

**One trap worth repeating here:** pageviews and custom events share one dataset.
Event rows are written with `newVisitor = 0` and `bounce = 0`, so `visitors` and
`bounceRate` are *always* zero under an event scope. The API omits those fields
rather than return misleading zeros.

---

## Deploying your own

Prerequisites: a Cloudflare account, Node 20+, and Yarn 4 (via Corepack: `corepack enable`).

**1. Install and log in**

```bash
yarn install
cd packages/server
yarn wrangler login
```

**2. Enable Analytics Engine** — dashboard → Workers & Pages → Storage &
Databases → Analytics Engine. Create a dataset named exactly **`metricsDataset`**
(matching `analytics_engine_datasets` in `wrangler.json`). There is no CLI for
this, and nothing works without it: it is the datastore.

**3. Create a read token** at
[dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens)
with permission **Account → Account Analytics → Read**. The Worker uses it to
read data back via the SQL API. The OAuth login from step 1 only covers
deploying; these are separate jobs.

**4. Set the secrets**

```bash
wrangler secret put CF_ACCOUNT_ID     # from `wrangler whoami`
wrangler secret put CF_BEARER_TOKEN   # the token from step 3
wrangler secret put CF_API_TOKEN      # any long random string; bearer for /api/v1
wrangler secret put CF_PASSWORD_HASH  # bcrypt hash, NOT the plaintext password
wrangler secret put CF_JWT_SECRET     # signs the session cookie
```

Generate the password hash with:

```bash
node -e 'console.log(require("bcryptjs").hashSync(process.argv[1],12))' 'your-password'
```

**The dashboard is unauthenticated unless both `CF_PASSWORD_HASH` and
`CF_JWT_SECRET` are set.** Skip them and anyone with the URL can read your
analytics.

**5. Build and deploy**

```bash
yarn run copytracker && yarn run build && yarn run deploy
```

`copytracker` is not optional. `deploy` does not run it, and without it
`/tracker.js` ships empty — so no tracking at all.

**6. Custom domain (optional)**

`wrangler.json` binds this deployment to `app.analite.dev` via `routes`. Change
the pattern to your own hostname, or delete the block to serve only on
`*.workers.dev`. A custom domain must be a zone in the same Cloudflare account;
the deploy provisions the hostname itself. Expect up to a minute of TLS
provisioning before a new hostname responds.

### Long-term archiving (off by default)

Analytics Engine keeps 90 days. A daily cron can export each previous day as
Apache Arrow files to R2 so older history survives. It is disabled here because
R2 requires separate activation. To enable: turn on R2, create the buckets, and
restore this to `wrangler.json`:

```json
"r2_buckets": [
    {
        "bucket_name": "analite-daily-rollups",
        "preview_bucket_name": "analite-daily-rollups-dev",
        "binding": "DAILY_ROLLUPS"
    }
],
"triggers": { "crons": ["0 2 * * *"] }
```

---

## Development

```bash
yarn install

cd packages/server
yarn run dev          # local dev server
yarn run test         # vitest
yarn run typecheck
yarn run lint
```

Local development needs a `.dev.vars` file with the same variables as the
secrets above.

### Layout

| Path | Role |
|---|---|
| `packages/server/app/analytics/` | ingest (`collect.ts`), queries, schema |
| `packages/server/app/lib/` | timeframe, buckets, theme, API auth |
| `packages/server/app/routes/api.v1.*` | the JSON API |
| `packages/tracker/` | client and server tracking libraries |
| `packages/cli/` | interactive installer |

### Invariants

Break these and reported numbers go quietly wrong:

1. **Every counting query must call `eventScopeSql()`.** Forget it and custom
   events inflate pageview counts.
2. **Count with `SUM(_sample_interval)`, never `COUNT()`** — the latter
   under-reports as soon as sampling engages.
3. **Never interpolate an unsanitised string into SQL.** Analytics Engine has no
   parameterised queries. Event names are stripped of quotes; props are stored
   verbatim and must never be interpolated.
4. **`trackEvent` must not call `/cache`** — that endpoint advances the
   `Last-Modified` counter driving bounce attribution.
5. **Sub-hour buckets must be aligned** to a bucket boundary, or generated empty
   buckets will not match what `toStartOfInterval` returns and every bucket
   duplicates.
6. **Query an absolute window, not an interval string.** `intervalToSql` floors
   its upper bound to a bucket boundary, silently dropping up to five minutes of
   the most recent data.

Chart colours in `app/lib/theme.ts` are validated per theme for contrast and
colour-blind separation. Do not hand-edit a hex without re-running the validator
documented in that file.

---

## Branding

This repository ships **no logo or icon**. The artwork inherited from
Counterscale was removed rather than rebranded, since it is not ours to reuse
under a different name. If you add your own, drop the files in
`packages/server/public/` and reference them from `app/root.tsx`
(favicon, `og:image`, `twitter:image`) — and switch `twitter:card` back to
`summary_large_image` once a real image exists.

## License

MIT. See [LICENSE](LICENSE), which retains Ben Vinegar's original copyright
alongside this fork's.
