export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "counterscale-theme";

/**
 * Chart series colors.
 *
 * These live in TS rather than as CSS custom properties because Recharts sets
 * fill/stroke as SVG presentation attributes, and `var()` is not resolved in a
 * presentation attribute -- so `fill="hsl(var(--chart-1))"` silently renders
 * nothing. Keeping one source of truth here also keeps the tooltip swatches and
 * the marks from drifting apart.
 *
 * Both modes were validated with the data-viz palette validator against the
 * surface each one actually renders on (--card): #f6e9cb light, #221f1b dark.
 * All six checks pass in both modes -- lightness band, chroma floor, CVD
 * separation, normal-vision floor, and >= 3:1 contrast vs surface.
 *
 *   light: worst all-pairs CVD dE 8.3 (protan), normal-vision dE 24.7
 *   dark:  worst all-pairs CVD dE 9.5 (deutan), normal-vision dE 25.0
 *
 * Do not hand-edit a hex here. Re-run the validator for both modes and only
 * adopt a set that passes:
 *   node scripts/validate_palette.js "<hexes>" --mode light --surface "#f6e9cb" --pairs all
 */
export const CHART_COLORS: Record<
    Theme,
    { views: string; visitors: string; bounceRate: string; grid: string; axis: string }
> = {
    light: {
        views: "#c2491a",
        visitors: "#0f7d55",
        bounceRate: "#4a3aa7",
        grid: "#dccfae",
        axis: "#7a6f57",
    },
    dark: {
        views: "#e06430",
        visitors: "#1ea87a",
        bounceRate: "#8578e0",
        grid: "#332e28",
        axis: "#9a9086",
    },
};

export const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)";

/**
 * Returns the OS dark-mode media query, or null where it is unavailable.
 * matchMedia is absent in jsdom and in some embedded webviews, so every caller
 * must tolerate null rather than assume a browser.
 */
export function darkModeMediaQuery(): MediaQueryList | null {
    if (typeof window === "undefined") return null;
    if (typeof window.matchMedia !== "function") return null;
    return window.matchMedia(COLOR_SCHEME_QUERY);
}

/** Reads the stored preference, or null if the user has not chosen one. */
export function getStoredTheme(): Theme | null {
    try {
        const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (stored === "light" || stored === "dark") return stored;
    } catch {
        // localStorage can throw in private mode / when storage is blocked
    }
    return null;
}

/** Reads the persisted preference, falling back to the OS setting. */
export function getPreferredTheme(): Theme {
    if (typeof window === "undefined") return "light";

    const stored = getStoredTheme();
    if (stored) return stored;

    return darkModeMediaQuery()?.matches ? "dark" : "light";
}

/**
 * The class on <html> is the single source of truth for the active theme: it is
 * what the CSS variables key off, so anything that needs to match the rendered
 * surface (e.g. chart colors) must read it rather than re-deriving the
 * preference. Re-deriving is how you end up drawing dark-mode series colors on
 * the light surface, against which they were never validated.
 */
export function readThemeFromDom(): Theme {
    if (typeof document === "undefined") return "light";
    return document.documentElement.classList.contains("dark")
        ? "dark"
        : "light";
}

/** Applies the theme to <html> without persisting it. */
export function setThemeClass(theme: Theme) {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
}

/** Applies the theme to <html> and persists it as an explicit choice. */
export function applyTheme(theme: Theme) {
    setThemeClass(theme);

    try {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
        // non-fatal: the theme still applies for this page view
    }
}

/**
 * Runs before first paint to prevent a flash of the wrong theme. Inlined into
 * <head> in root.tsx, so it must be self-contained and dependency-free.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");var m=window.matchMedia&&window.matchMedia("${COLOR_SCHEME_QUERY}");var d=s==="dark"||s==="light"?s==="dark":!!(m&&m.matches);var r=document.documentElement;if(d)r.classList.add("dark");r.style.colorScheme=d?"dark":"light";}catch(e){}})();`;
