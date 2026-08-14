# @analite/eslint-config

Shared ESLint configurations for Analite packages.

## Usage

### Installation

This package is included as a dependency in the Analite monorepo.

### Standard Usage

Create a minimal `eslint.config.mjs` file in your package:

```js
import { createConfig } from "@analite/eslint-config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default createConfig({
    baseDirectory: __dirname,
    ignores: [
        "build/*",
        "node_modules",
        "dist/*",
        // Add any package-specific ignores
    ],
    // Configure based on package type
    includeReact: true, // Set to true for React packages
    includeTypeScript: true, // Set to true for TypeScript packages
    tsconfigRootDir: "./",
    project: "./tsconfig.json", // Path to your tsconfig.json
    additionalGlobals: {
        // Add any package-specific globals
        analite: true,
    },
});
```

### Advanced Usage with Granular Control

For more granular control, you can import individual configurations:

```js
import {
    createBaseConfig,
    createTypeScriptConfig,
    createReactConfig,
} from "@analite/eslint-config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default [
    ...createBaseConfig({
        baseDirectory: __dirname,
        ignores: ["build/*", "node_modules", "dist/*"],
        additionalGlobals: { analite: true },
    }),
    ...createReactConfig({ baseDirectory: __dirname }),
    ...createTypeScriptConfig({
        baseDirectory: __dirname,
        tsconfigRootDir: "./",
        project: "./tsconfig.json",
    }),
    // Add any package-specific rules
    {
        files: ["**/*.{ts,tsx}"],
        rules: {
            // Your custom rules here
        },
    },
];
```
