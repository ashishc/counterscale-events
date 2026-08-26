import { createTheme, type MantineColorsTuple } from "@mantine/core";

/**
 * Mantine theme for Analite.
 *
 * DIRECTION. Calm, cool, high-clarity: a near-white page in light mode and a deep
 * slate-black in dark mode, hairline borders instead of shadows, one indigo accent,
 * and numbers set in a tabular monospace so columns line up. The previous look was
 * a warm cream page with a saturated orange border on every element, which meant
 * the loudest thing on screen was the chrome rather than the data.
 *
 * The two CARD surfaces below -- #ffffff light and #14171d dark -- are the surfaces
 * the chart palette in app/lib/theme.ts is validated against. If you change them,
 * re-run scripts/validate-palette.mjs for both and update that file too; a surface
 * change silently invalidates every contrast and colour-vision guarantee.
 */

/** Indigo accent. Index 6 is what Mantine uses for filled backgrounds. */
const indigo: MantineColorsTuple = [
    "#eef2ff",
    "#e0e7ff",
    "#c7d2fe",
    "#a5b4fc",
    "#818cf8",
    "#6366f1",
    "#4f46e5",
    "#4338ca",
    "#3730a3",
    "#312e81",
];

/** Cool neutral ramp for text, borders and muted surfaces. */
const slate: MantineColorsTuple = [
    "#f8fafc",
    "#f1f5f9",
    "#e2e8f0",
    "#cbd5e1",
    "#94a3b8",
    "#64748b",
    "#475569",
    "#334155",
    "#1e293b",
    "#0f172a",
];

/**
 * Mantine's dark scheme reads this tuple by index, so the positions are not
 * arbitrary: 0 is the brightest text, 4 is the border colour, 6 is hover, and 7 is
 * the default surface for Paper/Card. 9 is the page behind them.
 */
const dark: MantineColorsTuple = [
    "#c9cedb",
    "#adb4c4",
    "#8d95a8",
    "#6c748a",
    "#2a3040", // borders
    "#1f2430",
    "#191d27", // hover
    "#14171d", // card surface -- validated against the chart palette
    "#0f1218",
    "#0b0d12", // page
];

export const mantineTheme = createTheme({
    colors: { indigo, slate, dark },
    primaryColor: "indigo",
    // 6 on white and 4 on near-black both clear 3:1 against their surface.
    primaryShade: { light: 6, dark: 4 },

    // System stack -- no webfont, because this is a self-hosted tool whose owner
    // pays the egress.
    fontFamily:
        "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    /**
     * Numbers are set in this. Tabular, so digits occupy equal width and a column
     * of figures aligns on the decimal instead of shimmering as values change --
     * which is most of what a dashboard displays.
     */
    fontFamilyMonospace:
        "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Monaco, Consolas, monospace",

    headings: {
        fontWeight: "600",
        sizes: {
            h1: { fontSize: "1.5rem", lineHeight: "1.3" },
            h2: { fontSize: "1.125rem", lineHeight: "1.35" },
            h3: { fontSize: "0.9375rem", lineHeight: "1.4" },
        },
    },

    defaultRadius: "md",
    radius: { sm: "5px", md: "9px", lg: "14px" },

    // A dashboard is read, not admired: tighten the vertical rhythm so more of the
    // page is data. Mantine's defaults are tuned for marketing-density pages.
    spacing: {
        xs: "0.5rem",
        sm: "0.75rem",
        md: "1rem",
        lg: "1.5rem",
        xl: "2rem",
    },

    components: {
        Card: {
            defaultProps: {
                // Border, not shadow. Fifteen shadowed cards on one page reads as
                // noise, and a hairline survives both colour schemes identically.
                withBorder: true,
                shadow: "none",
                radius: "md",
                padding: "md",
            },
        },
        Paper: {
            defaultProps: { withBorder: true, shadow: "none", radius: "md" },
        },
        Table: {
            defaultProps: { verticalSpacing: 6, horizontalSpacing: "sm" },
        },
        Tooltip: {
            defaultProps: { withArrow: true, openDelay: 250 },
        },
        SegmentedControl: {
            defaultProps: { size: "xs", radius: "md" },
        },
    },
});
