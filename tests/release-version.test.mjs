// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "@igorjs/pure-test";
import { packageVersionMismatch } from "../scripts/verify-package-version.mjs";

describe("release package version check", () => {
  it("accepts matching stable and prerelease tags", () => {
    expect(packageVersionMismatch("v1.2.3", "1.2.3")).toBe(null);
    expect(packageVersionMismatch("v1.2.3-rc.1", "1.2.3-rc.1")).toBe(null);
  });

  it("rejects a tag that does not match the package version", () => {
    expect(packageVersionMismatch("v1.2.4", "1.2.3")).toContain("does not match");
  });

  it("skips the version comparison for development tags", () => {
    expect(packageVersionMismatch("dev-abc1234", "0.3.0")).toBe(null);
  });
});
