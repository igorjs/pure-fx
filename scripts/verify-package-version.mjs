// SPDX-License-Identifier: Apache-2.0

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const packageVersionMismatch = (tag, packageVersion) => {
  if (tag.startsWith("dev-")) return null;
  const tagVersion = tag.startsWith("v") ? tag.slice(1) : tag;
  return tagVersion === packageVersion
    ? null
    : `Release tag version ${tagVersion} does not match package version ${packageVersion}.`;
};

const main = async () => {
  const tag = process.env.RELEASE_TAG;
  if (!tag) throw new Error("RELEASE_TAG is required.");

  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const mismatch = packageVersionMismatch(tag, packageJson.version);
  if (mismatch) throw new Error(mismatch);
  process.stdout.write(`Release tag ${tag} matches package version ${packageJson.version}.\n`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
