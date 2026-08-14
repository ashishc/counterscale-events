import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

import {
    applyTheme,
    darkModeMediaQuery,
    getPreferredTheme,
    getStoredTheme,
    readThemeFromDom,
    setThemeClass,
    THEME_STORAGE_KEY,
    type Theme,
} from "~/lib/theme";

/**
 * Returns the active theme by MIRRORING the class on <html>, which is what the
 * CSS variables actually key off. Everything that changes the theme does so by
 * changing that class, and this hook observes it -- so a consumer can never
 * disagree with the rendered surface.
 *
 * Initial state is "light" rather than a DOM read, so the first client render
 * matches the server render and React reports no hydration mismatch. The inline
 * script in root.tsx has already set the class, so nothing visibly flashes --
 * only consumers of this hook (the chart) settle one frame later.
 */
export function useTheme(): Theme {
    const [theme, setTheme] = useState<Theme>("light");

    useEffect(() => {
        const root = document.documentElement;
        const sync = () => setTheme(readThemeFromDom());

        sync();

        const observer = new MutationObserver(sync);
        observer.observe(root, {
            attributes: true,
            attributeFilter: ["class"],
        });

        // follow the OS setting, but only while the user has no explicit choice.
        // Only the class is updated; the observer above turns that into state.
        const media = darkModeMediaQuery();
        const onMediaChange = () => {
            if (getStoredTheme()) return; // explicit choice wins over the OS
            setThemeClass(media?.matches ? "dark" : "light");
        };
        media?.addEventListener("change", onMediaChange);

        // keep other tabs in sync
        const onStorage = (e: StorageEvent) => {
            if (e.key === THEME_STORAGE_KEY) setThemeClass(getPreferredTheme());
        };
        window.addEventListener("storage", onStorage);

        return () => {
            observer.disconnect();
            media?.removeEventListener("change", onMediaChange);
            window.removeEventListener("storage", onStorage);
        };
    }, []);

    return theme;
}

export default function ThemeToggle() {
    const theme = useTheme();
    const [mounted, setMounted] = useState(false);

    // the icon depends on client-only state, so render a stable placeholder
    // until mounted to keep hydration clean
    useEffect(() => setMounted(true), []);

    const next: Theme = theme === "dark" ? "light" : "dark";

    return (
        <button
            type="button"
            onClick={() => applyTheme(next)}
            aria-label={`Switch to ${next} mode`}
            title={`Switch to ${next} mode`}
            className="ml-2 p-1 rounded-md text-foreground/80 hover:text-foreground hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
            {/* both icons are 20px so the button never reflows on toggle */}
            {mounted && theme === "dark" ? (
                <Sun size={20} aria-hidden="true" />
            ) : (
                <Moon size={20} aria-hidden="true" />
            )}
        </button>
    );
}
