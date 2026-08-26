/* eslint-disable react-refresh/only-export-components */
import type { ReactElement, ReactNode } from "react";
import { MantineProvider } from "@mantine/core";
import {
    render as rtlRender,
    type RenderOptions,
} from "@testing-library/react";

import { mantineTheme } from "~/lib/mantine-theme";

/**
 * Test render that supplies the Mantine provider.
 *
 * Mantine components throw "MantineProvider was not found in component tree" if
 * rendered bare, so every test that mounts UI needs one. This follows React
 * Testing Library's documented custom-render pattern: the module re-exports all of
 * @testing-library/react and shadows `render`, so a test file only has to change
 * its import source -- no per-test wrapper boilerplate, and no way to forget the
 * provider in a new test.
 *
 * `env="test"` puts Mantine into its test mode, which disables transitions and
 * renders portalled content inline. Without it, anything inside a Modal, Menu,
 * Tooltip or Popover is mounted outside the container that `render` returns, and
 * queries scoped to it silently find nothing.
 */
function Providers({ children }: { children: ReactNode }) {
    return (
        <MantineProvider theme={mantineTheme} env="test">
            {children}
        </MantineProvider>
    );
}

function render(ui: ReactElement, options?: Omit<RenderOptions, "wrapper">) {
    return rtlRender(ui, { wrapper: Providers, ...options });
}

export * from "@testing-library/react";
export { render, Providers };
