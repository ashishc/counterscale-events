import {
    ActionIcon,
    Menu,
    useComputedColorScheme,
    useMantineColorScheme,
} from "@mantine/core";
import { Monitor, Moon, Sun } from "lucide-react";

import type { Theme } from "~/lib/theme";

/**
 * The colour scheme as actually rendered ("auto" already resolved).
 *
 * Chart series colours are validated per surface, so anything drawing marks must
 * ask this rather than reading the stored preference -- the stored value can be
 * "auto", which is not a surface.
 *
 * `getInitialValueInEffect: true` is required: the server cannot know the client's
 * OS preference, so the first client render must match the server's ("light") and
 * settle in an effect. Without it React reports a hydration mismatch.
 */
export function useTheme(): Theme {
    return useComputedColorScheme("light", { getInitialValueInEffect: true });
}

const OPTIONS = [
    { value: "light", label: "Light", Icon: Sun },
    { value: "dark", label: "Dark", Icon: Moon },
    { value: "auto", label: "System", Icon: Monitor },
] as const;

/**
 * Light / Dark / System, as three explicit choices rather than a two-way toggle.
 *
 * The old control flipped between light and dark, and "follow the OS" was an
 * invisible fourth state you got only by never having touched it -- once you
 * clicked, there was no way back to it. Showing the three options makes the
 * current state legible and every state reachable.
 */
export default function ThemeToggle() {
    const { colorScheme, setColorScheme } = useMantineColorScheme();
    const computed = useTheme();

    // The trigger shows what you are LOOKING AT, not what you picked: under
    // "System" a monitor glyph tells you nothing about whether it is currently
    // dark. The menu is where the chosen setting is disclosed.
    const TriggerIcon = computed === "dark" ? Moon : Sun;

    return (
        <Menu shadow="md" width={160} position="bottom-end">
            <Menu.Target>
                <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="lg"
                    aria-label="Colour scheme"
                >
                    <TriggerIcon size={18} aria-hidden="true" />
                </ActionIcon>
            </Menu.Target>

            <Menu.Dropdown>
                <Menu.Label>Colour scheme</Menu.Label>
                {OPTIONS.map(({ value, label, Icon }) => (
                    <Menu.Item
                        key={value}
                        leftSection={<Icon size={16} aria-hidden="true" />}
                        onClick={() => setColorScheme(value)}
                        // aria-checked rather than a tick glyph alone, so the
                        // active option is announced and not only drawn
                        role="menuitemradio"
                        aria-checked={colorScheme === value}
                        fw={colorScheme === value ? 600 : 400}
                    >
                        {label}
                    </Menu.Item>
                ))}
            </Menu.Dropdown>
        </Menu>
    );
}
