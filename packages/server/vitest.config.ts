// vitest.config.ts
import { defineConfig, coverageConfigDefaults } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
    test: {
        pool: 'forks', // Forces process isolation
        /**
         * Shims matchMedia / ResizeObserver / scrollTo. Without matchMedia, Mantine's
         * colour-scheme effect throws inside React's commit phase on every render, so
         * the run loops forever instead of failing -- it wrote 90 MB of stack traces
         * before being killed. See vitest.setup.ts.
         *
         * NOTE: this belongs here and not in vite.config.ts. Vitest prefers
         * vitest.config.* over vite.config.*, so a `test` block in the latter is
         * silently ignored -- which is easy to miss, because the run still works and
         * merely reports "setup 0ms".
         */
        setupFiles: ["./vitest.setup.ts"],
        coverage: {
            provider: "v8", // or 'v8'
            exclude: [
                "build",
                "public/tracker.js",
                ...coverageConfigDefaults.exclude,
            ],
        },
    },
    plugins: [tsconfigPaths()],
});
