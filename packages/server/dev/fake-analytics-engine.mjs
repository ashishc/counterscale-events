/**
 * Local stand-in for the Cloudflare Analytics Engine SQL API.
 *
 * WHY THIS EXISTS. The dashboard is unusable locally without Analytics Engine
 * credentials: the loader throws 501 without them, and with them it would read
 * production data. This serves the same response envelope
 * ({ meta, data, rows, rows_before_limit_at_least }) over canned numbers, so the
 * UI can be built and looked at in a browser.
 *
 * HOW IT ANSWERS ARBITRARY QUERIES. It does not implement SQL. It reads the
 * `<expr> as <alias>` list out of the SELECT clause and invents a value per alias,
 * which is enough because every query in app/analytics/ selects through aliases and
 * the client code only ever reads those names. Aliases with meaning to the UI
 * (isVisitor, isBounce, bucket, stat, ...) get purpose-built values; anything
 * unrecognised gets a stable pseudo-random number so new queries still return
 * something rather than undefined.
 *
 * Values are deterministic (seeded by the query text), so a reload does not make
 * every number jump -- which matters when you are comparing two screenshots.
 *
 * Run:  node dev/fake-analytics-engine.mjs [port]
 * Then: CF_SQL_URL=http://127.0.0.1:8788/sql in .dev.vars
 */
import { createServer } from "node:http";

const PORT = Number(process.argv[2] || 8788);

/** Deterministic 32-bit hash, so the same query always yields the same numbers. */
function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** Seeded PRNG in [0,1). */
function rng(seed) {
    let s = seed || 1;
    return () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        s >>>= 0;
        return s / 0xffffffff;
    };
}

/**
 * Physical column -> logical name, mirroring ColumnMappings in app/analytics/schema.ts.
 *
 * Needed because the breakdown queries (getAllCountsByColumn) select the column
 * WITHOUT an alias -- `SELECT blob3, double1 as isVisitor, ...` -- so the row key
 * the client reads is the physical name. Without this the label column comes back
 * undefined and every breakdown table renders "undefined".
 */
const COLUMN_NAMES = {
    blob1: "host",
    blob2: "userAgent",
    blob3: "path",
    blob4: "country",
    blob5: "referrer",
    blob6: "browserName",
    blob7: "deviceModel",
    blob8: "siteId",
    blob9: "browserVersion",
    blob10: "deviceType",
    blob11: "utmSource",
    blob12: "utmMedium",
    blob13: "utmCampaign",
    blob14: "utmTerm",
    blob15: "utmContent",
    blob16: "eventName",
    blob17: "eventProps",
    blob18: "platform",
    double1: "newVisitor",
    double2: "newSession",
    double3: "bounce",
    double4: "eventValue",
};

/**
 * Field names this query will return: every `as <alias>`, plus any bare column
 * reference in the SELECT list (which comes back under its physical name).
 */
function selectFields(sql) {
    const m = /select([\s\S]*?)\bfrom\b/i.exec(sql);
    if (!m) return [];

    const fields = [];
    for (const item of m[1].split(",")) {
        const aliased = /\bas\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(item);
        if (aliased) {
            fields.push(aliased[1]);
            continue;
        }
        // bare reference, e.g. "blob3"
        const bare = /^\s*((?:blob|double)\d+)\s*$/i.exec(item);
        if (bare) fields.push(bare[1]);
    }
    return fields;
}

/** Does this query group by a time bucket (so it wants a series, not one row)? */
function bucketAlias(sql) {
    return /toStartOfInterval[\s\S]*?\bas\s+([A-Za-z_][A-Za-z0-9_]*)/i.exec(
        sql,
    )?.[1];
}

const LABELS = {
    eventName: [
        "playback_started",
        "book_opened",
        "chapter_finished",
        "voice_changed",
        "session_time",
    ],
    eventProps: ['{"voice":"clara"}', '{"voice":"ryan"}', '{"voice":"nova"}'],
    path: ["/", "/reader", "/library", "/settings", "/about"],
    referrer: ["", "https://google.com", "https://news.ycombinator.com"],
    browserName: ["Chrome", "Safari", "Firefox", "Edge"],
    browserVersion: ["120.x.x.x", "17.x.x.x", "121.x.x.x"],
    country: ["US", "GB", "IN", "DE", "CA"],
    deviceType: ["desktop", "mobile", "tablet"],
    platform: ["macos", "web", "android", "extension"],
    host: ["openaloud.com", "analite.dev"],
    siteId: ["openaloud", "analite-dev"],
    utmSource: ["google", "newsletter", "twitter"],
    utmMedium: ["organic", "email", "social"],
    utmCampaign: ["launch", "summer_sale"],
    utmTerm: ["audiobook", "tts"],
    utmContent: ["ad1", "ad2"],
};

/** A value for one selected field in one row. */
function valueFor(field, rand, rowIndex, sql) {
    // physical column names resolve to their logical name first, so blob3 gets
    // paths rather than a meaningless number
    const alias = COLUMN_NAMES[field] ?? field;

    if (alias in LABELS) {
        const list = LABELS[alias];
        // Values must be UNIQUE across rows. Every query using these is a GROUP BY,
        // which by definition yields distinct values -- and a stub that repeats them
        // produces bugs that do not exist (Mantine's Select throws outright on
        // duplicate option values). Past the end of the list, suffix to stay unique.
        if (rowIndex < list.length) return list[rowIndex];
        return `${list[rowIndex % list.length]}-${Math.floor(rowIndex / list.length) + 1}`;
    }

    switch (alias) {
        // partition keys the client groups on
        case "newVisitor":
            return rowIndex % 2;
        case "newSession":
            return 0;
        case "bounce":
            return [1, -1, 0][rowIndex % 3];
        case "eventValue":
            return Number((rand() * 4000).toFixed(2));
        // newVisitor / bounce are partition keys the client groups on, not counts
        case "isVisitor":
            return rowIndex % 2;
        case "isBounce":
            return [1, -1, 0][rowIndex % 3];
        case "count":
            return Math.floor(rand() * 900) + 20;
        // the selected statistic in getEventValueStats -- keep it in a range that
        // exercises the formatter's decimal rules (sub-1, 1-100, >=100)
        case "stat":
            return Number((rand() * 4000).toFixed(2));
        default:
            // Unknown alias: still return a number so the UI renders rather than
            // showing NaN, and log it so a new query's shape is easy to notice.
            if (!warned.has(alias)) {
                warned.add(alias);
                console.log(`  (no rule for field "${alias}" -- returning a number)`);
            }
            return Math.floor(rand() * 500);
    }
}

const warned = new Set();

function respond(sql) {
    const rand = rng(hash(sql));
    const aliases = selectFields(sql);
    const bucket = bucketAlias(sql);

    // How many rows? A bucketed query wants one row per time bucket; a grouped
    // query wants a handful; a bare aggregate wants exactly one.
    let rows;
    if (bucket) {
        rows = 24;
    } else if (/\bgroup\s+by\b/i.test(sql)) {
        rows = 5;
    } else {
        rows = 1;
    }

    const data = [];
    for (let i = 0; i < rows; i++) {
        const row = {};
        for (const alias of aliases) {
            if (alias === bucket) {
                // Buckets must be ascending and formatted the way the SQL API
                // returns them ("YYYY-MM-DD HH:MM:SS", UTC, no timezone suffix).
                const t = new Date(Date.now() - (rows - 1 - i) * 3600_000);
                row[alias] = t.toISOString().slice(0, 19).replace("T", " ");
            } else {
                row[alias] = valueFor(alias, rand, i, sql);
            }
        }
        data.push(row);
    }

    return {
        meta: aliases.map((name) => ({ name, type: "String" })),
        data,
        rows: data.length,
        rows_before_limit_at_least: data.length,
    };
}

createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
        const firstLine =
            body.trim().split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "";
        console.log(`SQL  ${firstLine.slice(0, 90)}`);

        const payload = respond(body);
        res.writeHead(200, {
            "content-type": "application/json;charset=UTF-8",
            // the dev server and this stub are different origins
            "access-control-allow-origin": "*",
        });
        res.end(JSON.stringify(payload));
    });
}).listen(PORT, "127.0.0.1", () => {
    console.log(
        `fake Analytics Engine listening on http://127.0.0.1:${PORT}\n` +
            `set CF_SQL_URL=http://127.0.0.1:${PORT}/sql in packages/server/.dev.vars`,
    );
});
