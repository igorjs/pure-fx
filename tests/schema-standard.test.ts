// SPDX-License-Identifier: Apache-2.0

import { Schema, type StandardSchemaV1 } from "../src/index.js";

const User = Schema.object({ name: Schema.string });
const standardSchema: StandardSchemaV1<unknown, { name: string }> = User;
const output: StandardSchemaV1.InferOutput<typeof User> = { name: "Ada" };
const input: StandardSchemaV1.InferInput<typeof User> = { arbitrary: true };

void standardSchema;
void output;
void input;
