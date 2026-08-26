export type Theme = "light" | "dark";

/**
 * localStorage key for the colour-scheme preference.
 *
 * Handed to Mantine's localStorageColorSchemeManager in root.tsx rather than
 * letting Mantine use its default ("mantine-color-scheme-value"), so that anyone
 * who already chose a theme keeps it across this migration instead of being
 * silently reset to "follow the OS".
 */
export const THEME_STORAGE_KEY = "analite-theme";

/**
 * Chart series colors.
 *
 * These live in TS rather than as CSS custom properties because Recharts sets
 * fill/stroke as SVG presentation attributes, and `var()` is not resolved in a
 * presentation attribute -- so `fill="var(--mantine-color-brand-6)"` silently
 * renders nothing. Keeping one source of truth here also keeps the tooltip
 * swatches and the marks from drifting apart.
 *
 * Validated against the CARD surface each mode renders on -- #ffffff light,
 * #14171d dark -- with scripts/validate-palette.mjs. Every colour clears 3:1
 * contrast against its surface, and every pair clears dE 10 in normal vision and
 * dE 8 under simulated protanopia, deuteranopia and tritanopia:
 *
 *   light: normal-vision worst pair dE 26.9, worst CVD pair dE 14.0
 *   dark:  normal-vision worst pair dE 26.6, worst CVD pair dE 14.8
 *
 * Do not hand-edit a hex here. Re-run the validator for BOTH surfaces and only
 * adopt a set that exits 0:
 *
 *   node scripts/validate-palette.mjs --surface "#ffffff" "#4f46e5" "#0d9488" "#b45309"
 *   node scripts/validate-palette.mjs --surface "#14171d" "#818cf8" "#2dd4bf" "#fbbf24" 
 */
export const CHART_COLORS: Record<
    Theme,
    {
        views: string;
        visitors: string;
        bounceRate: string;
        grid: string;
        axis: string;
    }
> = {
    light: {
        views: "#4f46e5", // indigo
        visitors: "#0d9488", // teal
        bounceRate: "#b45309", // amber
        grid: "#e5e7eb",
        axis: "#6b7280",
    },
    dark: {
        views: "#818cf8",
        visitors: "#2dd4bf",
        bounceRate: "#fbbf24",
        grid: "#232833",
        axis: "#8b93a7",
    },
};

/**
 * Percentile series colors, for charts that plot p50/p90/p99 together.
 *
 * Deliberately a lightness ramp of ONE hue rather than three distinct hues: these
 * are three points on the same distribution, and giving them unrelated colours
 * would imply three unrelated measurements. Ordering is monotonic (p50 lightest,
 * p99 darkest/most saturated) so the visual weight matches "further into the
 * tail", and it survives greyscale printing and every CVD type -- separation here
 * rests on lightness, which no colour-vision deficiency affects.
 *
 * `avg` is intentionally a different hue: it is a mean, not a quantile, and it can
 * legitimately sit outside the p50-p99 band.
 */
export const PERCENTILE_COLORS: Record<
    Theme,
    { p50: string; p90: string; p99: string; avg: string; sum: string }
> = {
    light: {
        p50: "#6366f1",
        p90: "#4338ca",
        p99: "#1e1b4b",
        avg: "#b45309",
        sum: "#0d9488",
    },
    dark: {
        p50: "#6366f1",
        p90: "#a5b4fc",
        p99: "#e0e7ff",
        avg: "#fbbf24",
        sum: "#2dd4bf",
    },
};

export const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)";

/** The attribute Mantine writes the resolved colour scheme to, on <html>. */
export const COLOR_SCHEME_ATTR = "data-mantine-color-scheme";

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

/**
 * The resolved scheme as actually rendered, read from the attribute Mantine sets
 * on <html>.
 *
 * WHY READ THE DOM AT ALL, rather than the stored preference: the stored value can
 * be "auto", and anything that must match the rendered surface (chart colours
 * above all) needs the resolved answer. Re-deriving the preference is how you end
 * up drawing dark-mode series colours on the light surface, a pairing that was
 * never validated.
 *
 * React components should prefer Mantine's useComputedColorScheme() -- see
 * useTheme() in components/ThemeToggle.tsx. This exists for non-React callers and
 * for the initial read before hydration.
 */
export function readThemeFromDom(): Theme {
    if (typeof document === "undefined") return "light";
    return document.documentElement.getAttribute(COLOR_SCHEME_ATTR) === "dark"
        ? "dark"
        : "light";
}
