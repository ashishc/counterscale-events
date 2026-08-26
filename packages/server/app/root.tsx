/// <reference types="vite/client" />
import styles from "./globals.css?url";
import { LoaderFunctionArgs, type LinksFunction } from "react-router";

import {
    Links,
    Meta,
    Outlet,
    Scripts,
    ScrollRestoration,
    useLoaderData,
} from "react-router";

import {
    Anchor,
    AppShell,
    Box,
    Container,
    Group,
    MantineProvider,
    Text,
    localStorageColorSchemeManager,
    ColorSchemeScript,
    mantineHtmlProps,
} from "@mantine/core";
import { Notifications } from "@mantine/notifications";

/**
 * Mantine's stylesheets, imported as URLs and served through `links()` below rather
 * than as JS side-effect imports.
 *
 * WHY NOT `import "@mantine/core/styles.css"`. That route makes the styles part of
 * the JS module graph, so they are injected by script. React Router inlines critical
 * CSS for the SSR pass and then drops it on hydration, expecting the bundle's
 * injected styles to take over -- and if the bundle is slow, blocked or errors, the
 * page ends up fully rendered and completely unstyled. Real <link> elements are
 * fetched by the browser independently of JS, cannot be removed by hydration, and
 * block paint so there is no flash of unstyled content.
 */
import mantineCoreStyles from "@mantine/core/styles.css?url";
import mantineChartsStyles from "@mantine/charts/styles.css?url";
import mantineDatesStyles from "@mantine/dates/styles.css?url";
import mantineNotificationsStyles from "@mantine/notifications/styles.css?url";
import mantineSpotlightStyles from "@mantine/spotlight/styles.css?url";

import { getUser, isAuthEnabled } from "~/lib/auth";
import { THEME_STORAGE_KEY } from "~/lib/theme";
import { mantineTheme } from "~/lib/mantine-theme";
import ThemeToggle from "~/components/ThemeToggle";

export const links: LinksFunction = () => [
    // Order is load-bearing: Mantine first, ours last, so our overrides win on
    // equal specificity rather than losing to whichever happened to load later.
    { rel: "stylesheet", href: mantineCoreStyles },
    { rel: "stylesheet", href: mantineChartsStyles },
    { rel: "stylesheet", href: mantineDatesStyles },
    { rel: "stylesheet", href: mantineNotificationsStyles },
    { rel: "stylesheet", href: mantineSpotlightStyles },
    { rel: "stylesheet", href: styles },
];

/**
 * Reuses the pre-existing preference key instead of Mantine's default, so a user
 * who already chose light or dark is not silently reset to "follow the OS" by this
 * migration. See THEME_STORAGE_KEY.
 */
const colorSchemeManager = localStorageColorSchemeManager({
    key: THEME_STORAGE_KEY,
});

/**
 * Generate GitHub information based on the version format
 * @param version - Version string (semver or git SHA)
 * @returns Object with GitHub URL and display version
 */
function getVersionMeta(version: string | null | undefined): {
    url: string | null;
    name: string | null;
} {
    if (!version) return { url: null, name: null };

    // Check if it's a semver (e.g., 1.2.3) or a git SHA
    const isSemver = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version);

    if (isSemver) {
        // Link to release page for semver
        return {
            url: `https://github.com/ashishc/analite.dev/releases/tag/v${version}`,
            name: version,
        };
    } else {
        // Link to commit for git SHA - show only first 7 characters
        return {
            url: `https://github.com/ashishc/analite.dev/commit/${version}`,
            name: version.slice(0, 7),
        };
    }
}

export const loader = async ({ context, request }: LoaderFunctionArgs) => {
    // specified during deploy via wrangler --var VERSION:value
    const version = context.cloudflare?.env?.VERSION;
    const user = await getUser(request, context.cloudflare.env);

    return {
        version: {
            ...getVersionMeta(version),
        },
        origin: new URL(request.url).origin,
        url: request.url,
        user,
        isAuthEnabled: isAuthEnabled(context.cloudflare.env),
    };
};

export const Layout = ({ children = [] }: { children: React.ReactNode }) => {
    const data = useLoaderData<typeof loader>() ?? {
        version: {
            url: "https://example.com/",
            name: "0.0.1",
        },
        origin: "analite.dev",
        url: "https://analite.dev/",
    };

    return (
        // mantineHtmlProps sets the attributes ColorSchemeScript writes to, so the
        // server-rendered <html> and the pre-paint script agree.
        <html lang="en" {...mantineHtmlProps}>
            <head>
                <meta charSet="utf-8" />
                <meta
                    name="viewport"
                    content="width=device-width, initial-scale=1"
                />
                <meta name="robots" content="noindex" />

                {/* Applies the colour scheme before first paint, so there is no
                    flash of the wrong theme. Must stay in <head>, ahead of the
                    CSS. Replaces the hand-rolled THEME_INIT_SCRIPT; the key is
                    passed so it reads the same storage entry as the provider. */}
                <ColorSchemeScript localStorageKey={THEME_STORAGE_KEY} />

                <meta property="og:url" content={data.url} />
                <meta property="og:type" content="website" />
                <meta property="og:title" content="Analite" />
                <meta
                    property="og:description"
                    content="Scalable web analytics you run yourself on Cloudflare"
                />

                {/* no branded image yet, so the plain card rather than a broken large one */}
                <meta name="twitter:card" content="summary" />
                <meta property="twitter:domain" content="analite.dev" />
                <meta property="twitter:url" content={data.url} />
                <meta name="twitter:title" content="Analite" />
                <meta
                    name="twitter:description"
                    content="Scalable web analytics you run yourself on Cloudflare"
                />
                <Meta />
                <Links />
            </head>
            <body>
                <MantineProvider
                    theme={mantineTheme}
                    colorSchemeManager={colorSchemeManager}
                    defaultColorScheme="auto"
                >
                    <Notifications position="bottom-right" limit={3} />
                    {children}
                </MantineProvider>
                <ScrollRestoration />
                <Scripts />
                <script
                    id="analite-script"
                    data-site-id="analite-dev"
                    src="/tracker.js"
                ></script>
            </body>
        </html>
    );
};

export default function App() {
    const data = useLoaderData<typeof loader>();

    // Check if current domain is a subdomain of analite.dev
    const currentOrigin = new URL(data.url).hostname;
    const isAnaliteSubdomain = currentOrigin.endsWith(".analite.dev");
    const homeUrl = isAnaliteSubdomain ? "https://analite.dev" : "/";

    return (
        <AppShell header={{ height: 56 }} padding={0}>
            <AppShell.Header>
                <Container size="xl" h="100%" px="md">
                    <Group h="100%" justify="space-between" wrap="nowrap">
                        <Anchor
                            href={homeUrl}
                            underline="never"
                            c="inherit"
                            fw={700}
                            fz="lg"
                        >
                            Analite
                        </Anchor>

                        <Group gap="xs" wrap="nowrap">
                            <Anchor
                                href="/dashboard"
                                underline="hover"
                                c="dimmed"
                                fz="sm"
                            >
                                Dashboard
                            </Anchor>
                            <Anchor
                                href="/admin-redirect"
                                target="_blank"
                                underline="hover"
                                c="dimmed"
                                fz="sm"
                                visibleFrom="sm"
                            >
                                Admin
                            </Anchor>
                            {data.user?.authenticated && data.isAuthEnabled && (
                                <Anchor
                                    href="/logout"
                                    underline="hover"
                                    c="dimmed"
                                    fz="sm"
                                >
                                    Logout
                                </Anchor>
                            )}
                            <Anchor
                                href="https://github.com/ashishc/analite.dev"
                                aria-label="Analite on GitHub"
                                display="flex"
                            >
                                <img
                                    className="gh-logo"
                                    width={18}
                                    height={18}
                                    src="/github-mark.svg"
                                    alt=""
                                />
                            </Anchor>
                            <ThemeToggle />
                        </Group>
                    </Group>
                </Container>
            </AppShell.Header>

            <AppShell.Main>
                <Container size="xl" px="md" py="md">
                    <Box component="main" role="main">
                        <Outlet />
                    </Box>

                    <Group justify="flex-end" mt="xl" pb="md">
                        <Text size="xs" c="dimmed">
                            Version{" "}
                            {data.version?.url ? (
                                <Anchor
                                    href={data.version.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    inherit
                                >
                                    {data.version.name}
                                </Anchor>
                            ) : (
                                "unknown"
                            )}
                        </Text>
                    </Group>
                </Container>
            </AppShell.Main>
        </AppShell>
    );
}
