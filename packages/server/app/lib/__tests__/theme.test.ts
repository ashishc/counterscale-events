// @vitest-environment jsdom
import { describe, expect, test, beforeEach, afterEach, vi } from "vitest";

import {
    applyTheme,
    CHART_COLORS,
    COLOR_SCHEME_QUERY,
    darkModeMediaQuery,
    getPreferredTheme,
    getStoredTheme,
    readThemeFromDom,
    setThemeClass,
    THEME_INIT_SCRIPT,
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).matchMedia = vi.fn().mockReturnValue(mql);
    return mql;
}

describe("theme preference", () => {
    beforeEach(() => {
        window.localStorage.clear();
        document.documentElement.className = "";
        document.documentElement.style.colorScheme = "";
    });

    afterEach(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        delete (window as any).matchMedia;
        vi.restoreAllMocks();
    });

    test("a stored preference wins over the OS setting", () => {
        stubMatchMedia(true); // OS says dark
        window.localStorage.setItem(THEME_STORAGE_KEY, "light");

        expect(getPreferredTheme()).toBe("light");
    });

    test("falls back to the OS setting when nothing is stored", () => {
        stubMatchMedia(true);
        expect(getPreferredTheme()).toBe("dark");

        stubMatchMedia(false);
        expect(getPreferredTheme()).toBe("light");
    });

    test("defaults to light when matchMedia is unavailable", () => {
        // jsdom, and some embedded webviews, have no matchMedia
        expect(window.matchMedia).toBeUndefined();
        expect(darkModeMediaQuery()).toBeNull();
        expect(getPreferredTheme()).toBe("light");
    });

    test("ignores a garbage stored value", () => {
        stubMatchMedia(false);
        window.localStorage.setItem(THEME_STORAGE_KEY, "chartreuse");

        expect(getStoredTheme()).toBeNull();
        expect(getPreferredTheme()).toBe("light");
    });

    test("survives localStorage throwing", () => {
        stubMatchMedia(true);
        vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
            throw new Error("blocked");
        });

        // falls through to the OS setting rather than propagating
        expect(getPreferredTheme()).toBe("dark");
    });
});

describe("applyTheme", () => {
    beforeEach(() => {
        window.localStorage.clear();
        document.documentElement.className = "";
    });

    test("adds the dark class, sets color-scheme, and persists", () => {
        applyTheme("dark");

        expect(document.documentElement.classList.contains("dark")).toBe(true);
        expect(document.documentElement.style.colorScheme).toBe("dark");
        expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    });

    test("removes the dark class going back to light", () => {
        applyTheme("dark");
        applyTheme("light");

        expect(document.documentElement.classList.contains("dark")).toBe(false);
        expect(document.documentElement.style.colorScheme).toBe("light");
        expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    });

    test("still applies the theme when persistence fails", () => {
        vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
            throw new Error("quota");
        });

        expect(() => applyTheme("dark")).not.toThrow();
        expect(document.documentElement.classList.contains("dark")).toBe(true);
    });
});

describe("THEME_INIT_SCRIPT", () => {
    beforeEach(() => {
        window.localStorage.clear();
        document.documentElement.className = "";
        document.documentElement.style.colorScheme = "";
    });

    afterEach(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        delete (window as any).matchMedia;
    });

    // This runs before paint and before hydration, so a throw here would leave
    // the page unstyled -- it must be safe under every environment.
    function runInitScript() {
        // eslint-disable-next-line no-new-func
        new Function(THEME_INIT_SCRIPT)();
    }

    test("applies dark from a stored preference", () => {
        window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
        runInitScript();

        expect(document.documentElement.classList.contains("dark")).toBe(true);
        expect(document.documentElement.style.colorScheme).toBe("dark");
    });

    test("a stored light preference beats an OS dark setting", () => {
        stubMatchMedia(true);
        window.localStorage.setItem(THEME_STORAGE_KEY, "light");
        runInitScript();

        expect(document.documentElement.classList.contains("dark")).toBe(false);
    });

    test("uses the OS setting when nothing is stored", () => {
        stubMatchMedia(true);
        runInitScript();

        expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    test("does not throw when matchMedia is missing", () => {
        expect(window.matchMedia).toBeUndefined();
        expect(() => runInitScript()).not.toThrow();
        expect(document.documentElement.classList.contains("dark")).toBe(false);
    });
});

describe("readThemeFromDom", () => {
    // Regression guard: chart colors must follow the class the CSS keys off, not
    // a re-derived preference. Otherwise dark series colors can be drawn on the
    // light surface, a pairing that was never validated for contrast/CVD.
    beforeEach(() => {
        document.documentElement.className = "";
    });

    test("reports the class actually on <html>, not the stored preference", () => {
        stubMatchMedia(true); // OS dark
        window.localStorage.setItem(THEME_STORAGE_KEY, "dark"); // stored dark
        document.documentElement.classList.remove("dark"); // but rendered light

        expect(getPreferredTheme()).toBe("dark");
        expect(readThemeFromDom()).toBe("light");
    });

    test("tracks the class both ways", () => {
        document.documentElement.classList.add("dark");
        expect(readThemeFromDom()).toBe("dark");

        document.documentElement.classList.remove("dark");
        expect(readThemeFromDom()).toBe("light");
    });
});

describe("setThemeClass", () => {
    beforeEach(() => {
        window.localStorage.clear();
        document.documentElement.className = "";
    });

    test("applies the class without persisting a choice", () => {
        setThemeClass("dark");

        expect(document.documentElement.classList.contains("dark")).toBe(true);
        // must NOT record an explicit preference -- this is used to follow the OS
        expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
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
