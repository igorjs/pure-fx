// SPDX-License-Identifier: Apache-2.0
/**
 * build.mjs - Clean TypeScript build.
 *
 * Run by: `pnpm run build`
 */

import { execSync } from "node:child_process";
import { rm } from "node:fs/promises";

// -- Clean + compile ----------------------------------------------------------

await rm("./dist", { recursive: true, force: true });
execSync("tsc", { stdio: "inherit" });

process.stdout.write("Build complete.\n");
