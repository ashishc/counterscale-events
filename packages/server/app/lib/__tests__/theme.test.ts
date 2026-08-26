// @vitest-environment jsdom
import { describe, expect, test, beforeEach, afterEach, vi } from "vitest";

import {
    CHART_COLORS,
    COLOR_SCHEME_ATTR,
    COLOR_SCHEME_QUERY,
    darkModeMediaQuery,
    PERCENTILE_COLORS,
    readThemeFromDom,
    THEME_STORAGE_KEY,
} from "../theme";

/** Installs a matchMedia stub (jsdom has none). */
function stubMatchMedia(matches: boolean) {
    const mql = {
        matches,
        media: COLOR_SCHEME_QUERY,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    };

    (window as any).matchMedia = vi.fn().mockReturnValue(mql);
    return mql;
}

describe("darkModeMediaQuery", () => {
    afterEach(() => {
        delete (window as any).matchMedia;
        vi.restoreAllMocks();
    });

    test("returns the query when matchMedia exists", () => {
        stubMatchMedia(true);
        expect(darkModeMediaQuery()?.matches).toBe(true);
    });

    test("returns null when matchMedia is unavailable", () => {
        // Some embedded webviews have no matchMedia, and callers must tolerate
        // null rather than assuming a browser. The absence is created here rather
        // than inherited from the environment: vitest.setup.ts now shims
        // matchMedia for every test file (jsdom lacks it, and Mantine throws in an
        // unbounded loop without it), so relying on it being missing would make
        // this test pass or fail depending on setup it does not control.
        delete (window as any).matchMedia;

        expect(window.matchMedia).toBeUndefined();
        expect(darkModeMediaQuery()).toBeNull();
    });
});

describe("readThemeFromDom", () => {
    // Regression guard: chart colors must follow the scheme actually rendered,
    // not a re-derived preference. Otherwise dark series colors can be drawn on
    // the light surface, a pairing that was never validated for contrast/CVD.
    beforeEach(() => {
        document.documentElement.removeAttribute(COLOR_SCHEME_ATTR);
        window.localStorage.clear();
    });

    afterEach(() => {
        delete (window as any).matchMedia;
    });

    test("reports the rendered scheme, not the stored preference", () => {
        stubMatchMedia(true); // OS dark
        window.localStorage.setItem(THEME_STORAGE_KEY, "dark"); // stored dark
        document.documentElement.setAttribute(COLOR_SCHEME_ATTR, "light");

        expect(readThemeFromDom()).toBe("light");
    });

    test("tracks the attribute both ways", () => {
        document.documentElement.setAttribute(COLOR_SCHEME_ATTR, "dark");
        expect(readThemeFromDom()).toBe("dark");

        document.documentElement.setAttribute(COLOR_SCHEME_ATTR, "light");
        expect(readThemeFromDom()).toBe("light");
    });

    test("defaults to light when the attribute is absent", () => {
        // server render, or before Mantine's ColorSchemeScript has run
        expect(readThemeFromDom()).toBe("light");
    });

    test("treats an unrecognised attribute value as light", () => {
        document.documentElement.setAttribute(COLOR_SCHEME_ATTR, "chartreuse");
        expect(readThemeFromDom()).toBe("light");
    });
});

describe("CHART_COLORS", () => {
    // Guards the validated palette: a casual edit to a hex here silently breaks
    // the contrast / CVD guarantees documented in theme.ts.
    test("light and dark define the same roles", () => {
        expect(Object.keys(CHART_COLORS.light).sort()).toEqual(
            Object.keys(CHART_COLORS.dark).sort(),
        );
    });

    test("every value is a hex color", () => {
        for (const mode of ["light", "dark"] as const) {
            for (const [role, value] of Object.entries(CHART_COLORS[mode])) {
                expect(value, `${mode}.${role}`).toMatch(/^#[0-9a-f]{6}$/);
            }
        }
    });

    test("the three series are distinct within each mode", () => {
        for (const mode of ["light", "dark"] as const) {
            const { views, visitors, bounceRate } = CHART_COLORS[mode];
            expect(new Set([views, visitors, bounceRate]).size).toBe(3);
        }
    });

    test("light and dark use different steps for every series", () => {
        // dark mode must be selected for its own surface, never a straight reuse
        for (const role of ["views", "visitors", "bounceRate"] as const) {
            expect(CHART_COLORS.light[role]).not.toBe(CHART_COLORS.dark[role]);
        }
    });
});

describe("PERCENTILE_COLORS", () => {
    test("light and dark define the same roles", () => {
        expect(Object.keys(PERCENTILE_COLORS.light).sort()).toEqual(
            Object.keys(PERCENTILE_COLORS.dark).sort(),
        );
    });

    test("every value is a hex color", () => {
        for (const mode of ["light", "dark"] as const) {
            for (const [role, value] of Object.entries(
                PERCENTILE_COLORS[mode],
            )) {
                expect(value, `${mode}.${role}`).toMatch(/^#[0-9a-f]{6}$/);
            }
        }
    });

    test("p50/p90/p99 are distinct within each mode", () => {
        for (const mode of ["light", "dark"] as const) {
            const { p50, p90, p99 } = PERCENTILE_COLORS[mode];
            expect(new Set([p50, p90, p99]).size).toBe(3);
        }
    });

    /**
     * The percentile ramp must stay MONOTONIC in lightness, because that is the
     * only channel carrying the ordering -- it is what makes p50/p90/p99 readable
     * in greyscale and under every colour-vision deficiency. A well-meaning tweak
     * that makes p90 lighter than p50 destroys that without changing anything a
     * screenshot would reveal.
     */
    test("the ramp is monotonic in lightness, deepening toward the tail", () => {
        const luminance = (hex: string) => {
            const [r, g, b] = [1, 3, 5].map(
                (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
            );
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };

        // light mode: p50 lightest -> p99 darkest
        expect(luminance(PERCENTILE_COLORS.light.p50)).toBeGreaterThan(
            luminance(PERCENTILE_COLORS.light.p90),
        );
        expect(luminance(PERCENTILE_COLORS.light.p90)).toBeGreaterThan(
            luminance(PERCENTILE_COLORS.light.p99),
        );

        // dark mode inverts: on a near-black surface "deeper" reads as brighter
        expect(luminance(PERCENTILE_COLORS.dark.p50)).toBeLessThan(
            luminance(PERCENTILE_COLORS.dark.p90),
        );
        expect(luminance(PERCENTILE_COLORS.dark.p90)).toBeLessThan(
            luminance(PERCENTILE_COLORS.dark.p99),
        );
    });

    /**
     * `avg` is a mean, not a quantile, and may legitimately fall outside the
     * p50-p99 band. It must not be mistakable for a member of the ramp.
     */
    test("avg is a different hue from the percentile ramp", () => {
        for (const mode of ["light", "dark"] as const) {
            const { p50, p90, p99, avg } = PERCENTILE_COLORS[mode];
            expect([p50, p90, p99]).not.toContain(avg);
        }
    });
});
