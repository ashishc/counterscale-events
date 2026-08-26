import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";

import tseslint from "typescript-eslint";
import importPlugin from "eslint-plugin-import";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Creates a TypeScript ESLint configuration
 * @param {Object} options - Configuration options
 * @param {string} options.tsconfigRootDir - The root directory for the tsconfig
 * @param {string} options.project - The path to the tsconfig file
 * @returns {Array} ESLint configuration array
 */
export default function createTypeScriptConfig({
    baseDirectory,
    project = undefined,
} = {}) {
    return [
        tseslint.config(tseslint.configs.recommended),
        importPlugin.flatConfigs.recommended,
        {
            files: ["**/*.{ts,tsx}"],

            settings: {
                "import/internal-regex": "^~/",

                "import/resolver": {
                    typescript: {
                        alwaysTryTypes: true,
                        project: path.join(baseDirectory, project),
                    },
                },
            },

            rules: {
                "no-unused-vars": 0,
                // Strict typing is not enforced in this codebase -- `any` is
                // allowed, and plain JavaScript is a first-class citizen (see the
                // tsconfigs, where `strict` is off and `allowJs` is on). Leaving
                // this on would flag ordinary, intentional code.
                "@typescript-eslint/no-explicit-any": 0,
                // Same reasoning: non-null assertions and ts-comments are the
                // escape hatches you reach for when types are not the priority.
                "@typescript-eslint/no-non-null-assertion": 0,
                "@typescript-eslint/ban-ts-comment": 0,
                // Unused variables stay an error. This is not about type strictness
                // -- an unused binding is usually a real mistake (a rename half
                // applied, a forgotten import), and it costs nothing to fix.
                "@typescript-eslint/no-unused-vars": [
                    "error",
                    {
                        argsIgnorePattern: "^_",
                    },
                ],
            },
        },
    ];
}
