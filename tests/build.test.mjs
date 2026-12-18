// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@igorjs/pure-test";

describe("build output preservation", () => {
  it("keeps comment-like text inside strings, templates, and regular expressions", async () => {
    const output = await mkdtemp(join(tmpdir(), "pure-fx-build-fixture-"));
    try {
      execFileSync(
        "pnpm",
        [
          "exec",
          "tsc",
          "tests/fixtures/build-comment-preservation.ts",
          "--ignoreConfig",
          "--target",
          "ES2022",
          "--module",
          "ESNext",
          "--rootDir",
          "tests/fixtures",
          "--outDir",
          output,
        ],
        { stdio: "pipe" },
      );
      const emitted = await readFile(join(output, "build-comment-preservation.js"), "utf8");

      expect(emitted).toContain('"/* literal block */"');
      expect(emitted).toContain('"// literal line"');
      expect(emitted).toContain("/* template block */");
      expect(emitted).toContain("// template line");
      expect(emitted).toContain("/\\/\\* literal block \\*\\//");
    } finally {
      await rm(output, { recursive: true, force: true });
    }
  });

  it("leaves emitted files untouched after TypeScript compilation", async () => {
    const buildScript = await readFile(new URL("../scripts/build.mjs", import.meta.url), "utf8");

    expect(buildScript).toContain('execSync("tsc"');
    expect(buildScript).not.toContain(".replace(");
    expect(buildScript).not.toContain("writeFile");
  });
});
