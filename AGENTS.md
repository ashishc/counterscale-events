# AGENTS.md

Guidance for AI agents working with this app's analytics. This is a fork of
[Counterscale](https://github.com/benvinegar/counterscale) (MIT) that adds
**custom events**, **event counts**, and a **machine-readable JSON API**.

Read this before querying data or adding tracking. The single most important
thing to internalise is in [Data model](#data-model): pageviews and custom
events live in **one** dataset, and several fields are *structurally* zero for
events. Reporting those zeros as findings is the most likely way to be wrong.

---

## 1. What this system is

A self-hosted web analytics service running on Cloudflare Workers, storing data
in **Workers Analytics Engine** (a sampled, columnar time-series store — not a
relational database).

| Concern | Answer |
|---|---|
| Storage | Cloudflare Workers Analytics Engine, one dataset (`metricsDataset`) |
| Retention | **90 days.** Older data is gone, not archivable via the API |
| Exactness | **Estimates.** Analytics Engine samples; see [Sampling](#5-sampling-read-this-before-quoting-a-number) |
| Identity | Cookieless. No user ids, no cross-device stitching, no funnels |
| Write budget | 100k data points/day on the Workers free plan, **account-wide** |
| Granularity | 1 minute at finest; see [Time ranges and granularity](#4-time-ranges-and-granularity) |

### What this system cannot answer

Do not attempt these; they are not "hard", they are impossible with this schema:

- **Per-user journeys or funnels.** There is no stable user identifier. Visitor
  counts are derived from a cookieless daily heuristic, not identity.
- **Retention cohorts.** Requires identity across days.
- **Anything older than 90 days.**
- **Exact counts.** See sampling.
- **Joins.** Analytics Engine supports neither `JOIN` nor `UNION`. One table only.

If asked for one of these, say so plainly rather than approximating with
something that looks similar.

---

## 2. Data model

One dataset holds two kinds of row:

| Row kind | How to tell | Meaning |
|---|---|---|
| **Pageview** | `eventName` is `""` | someone loaded a page |
| **Custom event** | `eventName` is non-empty | your app reported something happened |

Every API endpoint reports **pageviews by default**. Pass `eventName` to scope
to a custom event.

A custom event carries:

- **name** — e.g. `playback_started`. Max 128 chars. Quotes and backslashes are
  stripped on ingest (the SQL API has no parameterised queries).
- **props** — an optional JSON string, e.g. `{"voice":"ryan","fmt":"epub"}`.
  Stored **verbatim**, so it stays parseable. Max 1024 chars; a longer payload is
  **dropped entirely** rather than truncated into broken JSON.
- **value** — an optional number, e.g. a duration in ms. Non-numeric input
  becomes `0`.

### ⚠️ The trap: zeros that are not measurements

Event rows are written with `newVisitor = 0` and `bounce = 0`. Therefore, **when
scoped to an event**:

```
visitors   is ALWAYS 0
bounceRate is ALWAYS 0
```

This is a property of the schema, not a finding about your users. The API omits
these fields under an event scope specifically so they cannot be misread — if you
query the underlying store directly, you must apply this knowledge yourself.

Conversely, `views` under an event scope **is** the event count. It is not a
pageview count.

---

## 3. Querying: the JSON API

Base path `/api/v1`. All endpoints are `GET`, return JSON (including errors), and
send `Cache-Control: no-store`.

### Authentication

```
Authorization: Bearer <CF_API_TOKEN>
```

Set the token with `npx wrangler secret put CF_API_TOKEN`. A dashboard JWT is
also accepted. If the deployment has no auth configured at all, requests are
allowed (matching dashboard behaviour). Failures return **401 JSON** — never a
redirect to a login page.

### Start here: `/api/v1/meta`

Always call this first. It is self-describing and tells you the site ids that
actually have data, the legal bucket sizes **per range**, the available
dimensions, and the caveats.

```bash
curl -H "Authorization: Bearer $CF_API_TOKEN" \
  "https://your-worker.workers.dev/api/v1/meta"
```

### Endpoints

| Endpoint | Returns |
|---|---|
| `/api/v1/meta` | capabilities, sites, buckets per range, caveats |
| `/api/v1/stats` | totals over a range |
| `/api/v1/timeseries` | a dense bucketed series |
| `/api/v1/events` | top events, or one event's property payloads |
| `/api/v1/breakdown` | top values for a dimension |

### Common parameters

| Param | Notes |
|---|---|
| `site` | **required.** From `/meta`'s `sites` |
| `interval` | `60m`, `6h`, `today`, `yesterday`, `1d`, `7d`, `30d`, `90d`. Default `7d` |
| `timezone` | IANA name, default `Etc/UTC`. Bucket edges use it; returned timestamps are UTC |
| `eventName` | scope to a custom event |
| `bucket` | `1m`, `5m`, `30m`, `1h`, `1d` (timeseries only) |
| `limit` / `page` | 1–100 (default 10) / 1-based |

Other filters compose with everything: `path`, `referrer`, `country`,
`browserName`, `browserVersion`, `deviceModel`, `deviceType`, `utmSource`,
`utmMedium`, `utmCampaign`, `utmTerm`, `utmContent`.

### Recipes

**Which events fire most, this week?**
```bash
curl -H "Authorization: Bearer $CF_API_TOKEN" \
  "$BASE/api/v1/events?site=openaloud.com&interval=7d&limit=20"
```

**Did `playback_started` drop after this morning's deploy?** (1-minute resolution)
```bash
curl -H "Authorization: Bearer $CF_API_TOKEN" \
  "$BASE/api/v1/timeseries?site=openaloud.com&interval=60m&bucket=1m&eventName=playback_started"
```

**Which voices are actually used?** (property payloads for one event)
```bash
curl -H "Authorization: Bearer $CF_API_TOKEN" \
  "$BASE/api/v1/events?site=openaloud.com&interval=30d&eventName=playback_started"
```

**Which pages produce the most playbacks?** (dimension × event)
```bash
curl -H "Authorization: Bearer $CF_API_TOKEN" \
  "$BASE/api/v1/breakdown?site=openaloud.com&interval=7d&dimension=path&eventName=playback_started"
```

**Is the TTS error rate up on mobile?**
```bash
curl -H "Authorization: Bearer $CF_API_TOKEN" \
  "$BASE/api/v1/stats?site=openaloud.com&interval=1d&eventName=tts_error&deviceType=mobile"
```

### Error contract

| Status | Meaning | What to do |
|---|---|---|
| 400 | bad parameter | the body lists `supported` / `allowed` values — use them |
| 401 | missing/invalid credential | fix the bearer token; do not retry unchanged |
| 502 | Analytics Engine failed | transient; retry with backoff |

A too-fine `bucket` for the chosen `interval` is a **400, not a silent clamp** —
so you always know the resolution you received is the one you asked for. (The
dashboard clamps instead, because a human is watching.)

---

## 4. Time ranges and granularity

Bucket sizes: **1m, 5m, 30m, 1h, 1d**. A bucket is only legal where it yields
≤600 points, because every bucket is a JSON row and a chart point.

| Range | Default bucket | Finest legal |
|---|---|---|
| `60m` | `1m` | `1m` |
| `6h` | `5m` | `1m` |
| `today` / `yesterday` / `1d` | `1h` | `5m` |
| `7d` | `1d` | `30m` |
| `30d` / `90d` | `1d` | `1h` |

Ask `/meta` (`bucketsByInterval`) rather than hardcoding this table.

**1 minute is the floor.** Analytics Engine's `toStartOfInterval` does support
`SECOND`, and the `timestamp` column is second-resolution, so per-second
bucketing is technically expressible — it is deliberately not offered, because
sampling makes it misleading (see below), not because it fails.

Series are **dense**: empty buckets come back as zeros, evenly spaced, so you can
diff two series positionally without alignment work.

---

## 5. Sampling: read this before quoting a number

Analytics Engine downsamples under load, **on write and on read**. Counts are
de-sampled sums (`SUM(_sample_interval)`), not `COUNT()`. Consequences:

1. **Every count is an estimate.** Say "about 1,400", not "exactly 1,417".
2. **Fine buckets look quantised.** One retained row contributes its *whole*
   sample interval, so a 1-minute bucket can jump by 10 or 100 at once. A spiky
   1-minute series on a low-volume event is usually a sampling artefact, not a
   traffic burst. Widen the bucket before believing a spike.
3. **Small differences are not signal.** Do not report a 3% change between two
   sampled periods as a trend.

Every API response includes `"sampled": true` as a standing reminder.

---

## 6. Emitting events from an app

Client-side, via `@counterscale/tracker`:

```ts
import * as Counterscale from "@counterscale/tracker";

Counterscale.init({ siteId: "openaloud.com", reporterUrl: "https://.../collect" });

Counterscale.trackEvent("playback_started", {
    props: { voice: "ryan", fmt: "epub" },
    value: 820, // e.g. time-to-first-audio in ms
});
```

Via the CDN script tag, the same API is on the global:

```js
window.counterscale.trackEvent("playback_started", { props: { voice: "ryan" } });
```

Server-side, via `@counterscale/tracker/server` — `url` is optional, since
backend events often have no page:

```ts
import * as Counterscale from "@counterscale/tracker/server";
await Counterscale.trackEvent("subscription_created", { value: 4900 });
```

### Rules for instrumenting

- **Name events `snake_case`, past tense, stable.** `playback_started`, not
  `Playback Started` or `playback-started-v2`. Names are a grouping key; renaming
  splits your history in two.
- **Keep cardinality low.** Event *names* are a small closed set. Never put an id,
  timestamp, URL, or user input in the name — put it in props, or leave it out.
- **Props are grouped as opaque strings.** `{"a":1,"b":2}` and `{"b":2,"a":1}`
  count as different payloads. Emit keys in a stable order, or expect fragmentation.
- **Budget your writes.** 100k data points/day is **account-wide** across all
  sites and datasets. One event per user action is fine; a progress ping every
  few seconds will exhaust it. Throttle or sample client-side.
- **Never send PII.** No emails, no names, no file contents, no full URLs of
  private documents. Props are stored verbatim and are readable by anyone with
  dashboard access.

---

## 7. Working on this codebase

| Path | Role |
|---|---|
| `packages/server/app/analytics/schema.ts` | column mapping; the pageview/event scope predicate |
| `packages/server/app/analytics/collect.ts` | ingest endpoint (`/collect`) |
| `packages/server/app/analytics/query.ts` | dashboard queries; bucketing |
| `packages/server/app/analytics/query.events.ts` | custom-event queries |
| `packages/server/app/lib/api.ts` | machine API auth + parameter validation |
| `packages/server/app/lib/buckets.ts` | granularity catalogue and guards |
| `packages/server/app/routes/api.v1.*.ts` | the JSON API |
| `packages/tracker/` | the client and server tracking libraries |

### Invariants — breaking these silently corrupts reported numbers

1. **Every counting query must scope itself** with `eventScopeSql()`. Forget it
   and custom events inflate pageview counts. This is covered by tests; if you
   add a query, add the predicate.
2. **Count with `SUM(_sample_interval)`, never `COUNT()`.** `COUNT()` under-reports
   as soon as sampling engages.
3. **Never interpolate an unsanitised string into SQL.** There are no parameterised
   queries. Event names are stripped of quotes; props are stored verbatim and must
   therefore **never** be interpolated into a query.
4. **Events must not touch the visit/bounce state machine.** `trackEvent` must not
   call the `/cache` endpoint — it advances the `Last-Modified` hit counter that
   drives bounce attribution.
5. **Sub-hour buckets must be aligned** to a bucket boundary, or generated empty
   buckets will not match what `toStartOfInterval` returns and every bucket
   duplicates.

### Commands

```bash
pnpm install
cd packages/server && pnpm run test        # vitest
cd packages/server && pnpm run typecheck
cd packages/server && pnpm run lint
```

Chart colours are validated for contrast and colour-blind separation per theme;
do not hand-edit a hex in `app/lib/theme.ts` without re-running the validator
documented in that file.
