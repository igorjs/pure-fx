// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "@igorjs/pure-test";

const { Schema } = await import("../dist/index.js");

describe("Schema Standard Schema v1 compatibility", () => {
  it("exposes typed synchronous validation through the standard protocol", () => {
    const schema = Schema.object({ name: Schema.string });
    const result = schema["~standard"].validate({ name: "Ada" });

    expect(schema["~standard"].version).toBe(1);
    expect(schema["~standard"].vendor).toBe("pure-fx");
    expect(result).toEqual({ value: { name: "Ada" } });
  });

  it("maps validation failures to standard issues with field paths", () => {
    const schema = Schema.object({ name: Schema.string });
    const result = schema["~standard"].validate({ name: 42 });

    expect(result).toEqual({
      issues: [
        {
          message: "string expected, received number",
          path: ["name"],
        },
      ],
    });
  });
});
