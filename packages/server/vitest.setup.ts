/**
 * Test environment shims.
 *
 * Runs before every test file (registered as `test.setupFiles` in vite.config.ts).
 *
 * WHY THIS IS NOT OPTIONAL. jsdom implements no `window.matchMedia`, and Mantine's
 * colour-scheme provider calls it unconditionally from a layout effect. The throw
 * propagates into React's commit phase, React re-renders the tree, the effect runs
 * again and throws again -- an unbounded loop. It does not surface as a failing
 * test: the run simply never finishes, while writing stack traces to stdout
 * (measured at 90 MB before being killed). A hang with no output is a much worse
 * failure mode than an assertion error, so the shim belongs here rather than in the
 * handful of test files that happen to notice.
 *
 * Files that declare `@vitest-environment jsdom` are the affected ones; happy-dom,
 * the default here, does provide matchMedia.
 */

/**
 * Reports "no preference" for every query.
 *
 * `matches: false` is the deliberate choice: it means tests run in light mode by
 * default and never depend on a simulated OS setting. Tests that care about dark
 * mode should stub matchMedia themselves rather than rely on this.
 */
function stubMatchMedia(query: string): MediaQueryList {
    return {
        matches: false,
        media: query,
        onchange: null,
        // The deprecated pair is still required: some libraries feature-detect on
        // addListener and fall through to it.
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
    } as unknown as MediaQueryList;
}

if (typeof window !== "undefined") {
    if (typeof window.matchMedia !== "function") {
        Object.defineProperty(window, "matchMedia", {
            // writable/configurable so a test can replace or delete it -- several
            // do exactly that to assert behaviour when matchMedia is missing.
            writable: true,
            configurable: true,
            value: stubMatchMedia,
        });
    }

    // recharts measures its container through ResizeObserver, which jsdom also
    // lacks. Without it any chart render throws.
    if (typeof window.ResizeObserver === "undefined") {
        window.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        } as unknown as typeof ResizeObserver;
        globalThis.ResizeObserver = window.ResizeObserver;
    }

    // jsdom throws "Not implemented" on scrollTo; React Router's ScrollRestoration
    // calls it during navigation.
    if (typeof window.scrollTo !== "function") {
        Object.defineProperty(window, "scrollTo", {
            writable: true,
            configurable: true,
            value: () => {},
        });
    }
}
