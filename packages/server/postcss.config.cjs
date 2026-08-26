/**
 * PostCSS configuration.
 *
 * Moved out of package.json's "postcss" field so that the Mantine preset's
 * options are readable, and so there is exactly one place PostCSS config lives
 * (postcss-load-config reads both, and two sources is how they drift).
 *
 * postcss-preset-mantine provides the mixins Mantine's own CSS relies on
 * (light-dark(), rem(), the light/dark selector helpers). Without it, Mantine
 * component styles compile but resolve colours incorrectly in dark mode.
 *
 * postcss-simple-vars exposes the breakpoint variables so `@media (max-width:
 * $mantine-breakpoint-sm)` works in our own CSS modules. The values must match
 * the theme's breakpoints or responsive styles disagree with responsive props.
 */
module.exports = {
    plugins: {
        "postcss-preset-mantine": {},
        "postcss-simple-vars": {
            variables: {
                "mantine-breakpoint-xs": "36em",
                "mantine-breakpoint-sm": "48em",
                "mantine-breakpoint-md": "62em",
                "mantine-breakpoint-lg": "75em",
                "mantine-breakpoint-xl": "88em",
            },
        },
        autoprefixer: {},
    },
};
