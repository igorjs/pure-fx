// Copyright 2026 igorjs. SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vite-plus";

export default defineConfig({
  check: {
    fmt: false,
  },
  fmt: {
    printWidth: 100,
    semi: true,
    singleQuote: false,
    tabWidth: 2,
    trailingComma: "all",
  },
  lint: {
    ignorePatterns: [
      ".ae/**",
      "coverage/**",
      "dist/**",
      "docs/**",
      "examples/**",
      "node_modules/**",
      "scripts/**",
      "tests/fixtures/**",
    ],
    options: {
      typeAware: false,
      typeCheck: false,
    },
  },
  run: {
    tasks: {
      "verify:static":
        "pnpm exec vp check && pnpm exec biome check && pnpm run check && pnpm run test:types",
      "verify:all":
        "pnpm exec vp check && pnpm exec biome check && pnpm run check && pnpm run build && pnpm test && pnpm run test:types",
      "test:unit": "pnpm run test",
      "test:cross-runtime": "pnpm run test:conformance",
    },
  },
});
