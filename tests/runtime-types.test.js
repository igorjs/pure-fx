// SPDX-License-Identifier: Apache-2.0
/**
 * runtime-types.test.js - Tests for the v0.2 runtime-types additions.
 *
 * Covers:
 *   - DateTimeValue: constructors, conversions, Temporal interop, eq/ord
 *   - DateTime TypeDef: schema branches, convenience statics, extend/non-instantiable
 *   - Struct composer: heterogeneous object -> ImmutableRecord
 *   - Vec -> ImmutableList, Dict -> ImmutableHashMap retrofit
 *
 * Uses @igorjs/pure-test. Tests the compiled dist/ output, not the source.
 */

import {
  Crypto,
  DateTime,
  DateTimeValue,
  Dict,
  Duration,
  HashMap,
  Immutable,
  Int,
  isImmutable,
  List,
  ListOf,
  MapOf,
  Record,
  Schema,
  Str,
  Struct,
  TypeDef,
  UUID,
  UUIDv1,
  UUIDv2,
  UUIDv3,
  UUIDv4,
  UUIDv5,
  UUIDv6,
  UUIDv7,
  UUIDv8,
  Vec,
} from "@igorjs/pure-fx";
import { describe, expect, it } from "@igorjs/pure-test";

describe("UUID", () => {
  it("parses UUID values and rejects invalid strings", () => {
    expect(UUID.parse("550e8400-e29b-41d4-a716-446655440000").isOk).toBe(true);
    expect(UUID.parse("not-a-uuid").isErr).toBe(true);
  });

  it("generates UUID v4 through the crypto helper", () => {
    const id = Crypto.uuidV4().unwrap();
    expect(UUIDv4.is(id)).toBe(true);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it("validates each standardized UUID version", () => {
    const validators = [UUIDv1, UUIDv2, UUIDv3, UUIDv4, UUIDv5, UUIDv6, UUIDv7, UUIDv8];
    for (const [index, validator] of validators.entries()) {
      const version = index + 1;
      const value = `550e8400-e29b-${version}1d4-a716-446655440000`;
      expect(validator.is(value)).toBe(true);
      expect(UUID.is(value)).toBe(true);
    }
    expect(UUID.is("00000000-0000-0000-0000-000000000000")).toBe(true);
    expect(UUID.is("ffffffff-ffff-ffff-ffff-ffffffffffff")).toBe(true);
  });

  it("generates UUID versions 1 through 8", async () => {
    const common = { timestamp: 1_700_000_000_000, nodeId: 0x010203040506n, clockSequence: 7 };
    const generated = [
      Crypto.uuidV1(common),
      Crypto.uuidV2({ ...common, localId: 42, domain: 0 }),
      Crypto.uuidV3("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "www.example.com"),
      Crypto.uuidV4(),
      await Crypto.uuidV5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "www.example.com"),
      Crypto.uuidV6(common),
      Crypto.uuidV7(1_700_000_000_000),
      Crypto.uuidV8({ customA: 0n, customB: 0, customC: 0n }),
    ];
    const validators = [UUIDv1, UUIDv2, UUIDv3, UUIDv4, UUIDv5, UUIDv6, UUIDv7, UUIDv8];
    for (const [index, result] of generated.entries()) {
      expect(result.isOk).toBe(true);
      expect(validators[index].is(result.value)).toBe(true);
    }
  });

  it("matches RFC 9562 name-based UUID vectors", async () => {
    const namespace = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
    expect(Crypto.uuidV3(namespace, "www.example.com").value).toBe(
      "5df41881-3aed-3515-88a7-2f4a814cf09e",
    );
    expect((await Crypto.uuidV5(namespace, "www.example.com")).value).toBe(
      "2ed6657d-e927-568b-95e1-2665a8aea6a2",
    );
  });

  it("matches RFC 9562 time-based UUID vectors", async () => {
    const common = {
      timestamp: 1_645_557_742_000,
      nodeId: 0x9f6bdeced846n,
      clockSequence: 0x33c8,
    };
    expect(Crypto.uuidV1(common).value).toBe("c232ab00-9414-11ec-b3c8-9f6bdeced846");
    expect(Crypto.uuidV6(common).value).toBe("1ec9414c-232a-6b00-b3c8-9f6bdeced846");
  });

  it("packs UUID v8 custom fields using the RFC 9562 layout", () => {
    expect(
      Crypto.uuidV8({ customA: 0x5c146b143c52n, customB: 0xafd, customC: 0x138a375d0df1fbf6n })
        .value,
    ).toBe("5c146b14-3c52-8afd-938a-375d0df1fbf6");
    expect(Crypto.uuidV8({ customA: 1n << 48n }).isErr).toBe(true);
    expect(Crypto.uuidV8({ customB: 0x1000 }).isErr).toBe(true);
    expect(Crypto.uuidV8({ customC: 1n << 62n }).isErr).toBe(true);
  });
});

// ── DateTimeValue ─────────────────────────────────────────────────────────────

describe("DateTimeValue", () => {
  it("constructs from epoch millis and round-trips", () => {
    const v = DateTimeValue.fromEpochMillis(1_700_000_000_000);
    expect(v.toEpochMillis()).toBe(1_700_000_000_000);
    expect(v.epochNanos).toBe(1_700_000_000_000_000_000n);
  });

  it("truncates fractional milliseconds", () => {
    const v = DateTimeValue.fromEpochMillis(1234.9);
    expect(v.epochNanos).toBe(1_234_000_000n);
  });

  it("constructs from epoch nanos preserving sub-ms precision", () => {
    const v = DateTimeValue.fromEpochNanos(1_700_000_000_123_456_789n);
    expect(v.epochNanos).toBe(1_700_000_000_123_456_789n);
    expect(v.toEpochMillis()).toBe(1_700_000_000_123); // ns truncated to ms
    expect(v.toDate().getTime()).toBe(1_700_000_000_123);
  });

  it("constructs from Date and from ISO string", () => {
    const d = new Date("2026-05-22T10:00:00.000Z");
    expect(DateTimeValue.fromDate(d).toISO()).toBe("2026-05-22T10:00:00.000Z");
    expect(DateTimeValue.fromISO("2026-05-22T10:00:00.000Z").toEpochMillis()).toBe(d.getTime());
  });

  it("now() returns a value at or after Date.now()", () => {
    const before = Date.now();
    const n = DateTimeValue.now().toEpochMillis();
    expect(n).toBeGreaterThanOrEqual(before);
  });

  it("is frozen / immutable", () => {
    const v = DateTimeValue.fromEpochMillis(0);
    expect(Object.isFrozen(v)).toBe(true);
    expect(() => {
      v.epochNanos = 5n;
    }).toThrow();
  });

  it("equals and compare order by instant", () => {
    const a = DateTimeValue.fromEpochMillis(1000);
    const b = DateTimeValue.fromEpochMillis(2000);
    const a2 = DateTimeValue.fromEpochMillis(1000);
    expect(a.equals(a2)).toBe(true);
    expect(a.equals(b)).toBe(false);
    expect(a.compare(b)).toBe(-1);
    expect(b.compare(a)).toBe(1);
    expect(a.compare(a2)).toBe(0);
  });

  it("exposes eq and ord typeclass instances", () => {
    const a = DateTimeValue.fromEpochMillis(1000);
    const b = DateTimeValue.fromEpochMillis(2000);
    expect(DateTimeValue.eq.equals(a, a)).toBe(true);
    expect(DateTimeValue.eq.equals(a, b)).toBe(false);
    expect(DateTimeValue.ord.compare(a, b)).toBe(-1);
    expect(DateTimeValue.ord.equals(a, a)).toBe(true);
    expect(DateTimeValue.ord.equals(a, b)).toBe(false);
  });
});

// ── DateTimeValue.toTemporal (both branches) ──────────────────────────────────

describe("DateTimeValue.toTemporal", () => {
  it("returns None when globalThis.Temporal is absent", () => {
    const saved = globalThis.Temporal;
    delete globalThis.Temporal;
    try {
      expect(DateTimeValue.fromEpochMillis(0).toTemporal().isNone).toBe(true);
    } finally {
      if (saved !== undefined) globalThis.Temporal = saved;
    }
  });

  it("returns Some(instant) when Temporal is available (stub)", () => {
    const saved = globalThis.Temporal;
    globalThis.Temporal = {
      Instant: {
        fromEpochNanoseconds(ns) {
          return { epochNanoseconds: ns, toString: () => String(ns) };
        },
      },
    };
    try {
      const opt = DateTimeValue.fromEpochNanos(42n).toTemporal();
      expect(opt.isSome).toBe(true);
      if (opt.isSome) expect(opt.value.epochNanoseconds).toBe(42n);
    } finally {
      if (saved === undefined) delete globalThis.Temporal;
      else globalThis.Temporal = saved;
    }
  });

  it("constructs from a Temporal.Instant-like and a ZonedDateTime-like value", () => {
    const instant = { epochNanoseconds: 7n, toString: () => "7" };
    const zoned = { toInstant: () => instant };
    expect(DateTimeValue.fromTemporal(instant).epochNanos).toBe(7n);
    expect(DateTimeValue.fromTemporal(zoned).epochNanos).toBe(7n);
  });
});

// ── DateTime TypeDef ──────────────────────────────────────────────────────────

describe("DateTime TypeDef", () => {
  it("parses ISO string, epoch number, Date, and an existing DateTimeValue", () => {
    expect(DateTime.parse("2026-05-22T10:00:00.000Z").isOk).toBe(true);
    expect(DateTime.parse(1_700_000_000_000).isOk).toBe(true);
    expect(DateTime.parse(new Date()).isOk).toBe(true);
    expect(DateTime.parse(DateTimeValue.fromEpochMillis(0)).isOk).toBe(true);
  });

  it("parses a Temporal.Instant-like value", () => {
    const instant = { epochNanoseconds: 7n, toString: () => "7" };
    const r = DateTime.parse(instant);
    expect(r.isOk).toBe(true);
    if (r.isOk) expect(r.value.epochNanos).toBe(7n);
  });

  it("rejects garbage, NaN, objects, and null", () => {
    expect(DateTime.parse("not-a-date").isErr).toBe(true);
    expect(DateTime.parse(Number.NaN).isErr).toBe(true);
    expect(DateTime.parse({}).isErr).toBe(true);
    expect(DateTime.parse(null).isErr).toBe(true);
  });

  it("parse yields a DateTimeValue", () => {
    const r = DateTime.parse("2026-05-22T10:00:00.000Z");
    expect(r.isOk).toBe(true);
    if (r.isOk) expect(r.value).toBeInstanceOf(DateTimeValue);
  });

  it("supports is and validate", () => {
    expect(DateTime.is("2026-05-22T10:00:00.000Z")).toBe(true);
    expect(DateTime.is("nope")).toBe(false);
    expect(DateTime.validate(123).isValid).toBe(true);
    expect(DateTime.validate("nope").isValid).toBe(false);
  });

  it("convenience constructors return DateTimeValue instances", () => {
    expect(DateTime.now()).toBeInstanceOf(DateTimeValue);
    expect(DateTime.fromEpochMillis(0)).toBeInstanceOf(DateTimeValue);
    expect(DateTime.fromDate(new Date(0)).toEpochMillis()).toBe(0);
  });

  it("is a TypeDef: tag, extendable, non-instantiable", () => {
    class Created extends DateTime {}
    expect(Created.tag).toBe("DateTime");
    expect(Created.parse(0).isOk).toBe(true);
    expect(() => new DateTime()).toThrow();
  });
});

// ── Struct composer ───────────────────────────────────────────────────────────

describe("Struct composer", () => {
  class UserId extends TypeDef("UserId", Schema.uuid) {}
  class Name extends TypeDef("Name", Schema.string) {}
  class User extends Struct({ id: UserId, name: Name }) {}

  const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";

  it("parses a valid heterogeneous object into an immutable record", () => {
    const r = User.parse({ id: VALID_UUID, name: "Ada" });
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value.id).toBe(VALID_UUID);
      expect(r.value.name).toBe("Ada");
      expect(() => {
        r.value.name = "x";
      }).toThrow();
    }
  });

  it("reports nested field errors with a path", () => {
    const r = User.parse({ id: "not-a-uuid", name: "Ada" });
    expect(r.isErr).toBe(true);
    if (r.isErr) expect(r.error.path).toContain("id");
  });

  it("rejects non-objects and missing fields", () => {
    expect(User.parse(null).isErr).toBe(true);
    expect(User.parse({ id: VALID_UUID }).isErr).toBe(true);
  });

  it("carries a structural tag and is a TypeDef", () => {
    expect(User.tag).toBe("Struct<id,name>");
    expect(User.is({ id: VALID_UUID, name: "Ada" })).toBe(true);
  });

  it("supports an empty field set", () => {
    class Empty extends Struct({}) {}
    expect(Empty.tag).toBe("Struct<>");
    expect(Empty.parse({}).isOk).toBe(true);
  });
});

// ── Vec -> frozen array ───────────────────────────────────────────────────────

describe("Vec returns a frozen array", () => {
  class Tag extends TypeDef("Tag", Schema.string) {}

  it("parses into a frozen readonly array", () => {
    const r = Vec(Tag).parse(["a", "b"]);
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(Array.isArray(r.value)).toBe(true);
      expect(r.value[0]).toBe("a");
      expect(r.value.length).toBe(2);
      expect(Object.isFrozen(r.value)).toBe(true);
      expect(() => {
        r.value.push("c");
      }).toThrow();
    }
  });

  it("parses an empty array", () => {
    const r = Vec(Tag).parse([]);
    expect(r.isOk).toBe(true);
    if (r.isOk) expect(r.value.length).toBe(0);
  });

  it("rejects non-arrays and bad elements", () => {
    expect(Vec(Tag).parse("nope").isErr).toBe(true);
    expect(Vec(Tag).parse([1]).isErr).toBe(true);
  });

  it("is cached by inner reference", () => {
    expect(Vec(Tag)).toBe(Vec(Tag));
  });
});

// ── Dict -> frozen object ─────────────────────────────────────────────────────

describe("Dict returns a frozen object", () => {
  it("parses into a frozen record", () => {
    const r = Dict(Str, Str).parse({ "content-type": "application/json" });
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value["content-type"]).toBe("application/json");
      expect(Object.isFrozen(r.value)).toBe(true);
    }
  });

  it("rejects non-objects and bad values", () => {
    expect(Dict(Str, Str).parse(null).isErr).toBe(true);
    expect(Dict(Str, Str).parse({ k: 1 }).isErr).toBe(true);
  });

  it("is cached by inner references", () => {
    expect(Dict(Str, Str)).toBe(Dict(Str, Str));
  });
});

// ── ListOf -> ImmutableList ───────────────────────────────────────────────────

describe("ListOf returns ImmutableList", () => {
  class Tag extends TypeDef("Tag", Schema.string) {}

  it("parses into an ImmutableList", () => {
    const r = ListOf(Tag).parse(["a", "b"]);
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(typeof r.value.map).toBe("function");
      expect(r.value.toMutable()).toEqual(["a", "b"]);
      expect(r.value.append("c").toMutable()).toEqual(["a", "b", "c"]);
      expect(r.value.toMutable()).toEqual(["a", "b"]); // original unchanged
    }
  });

  it("rejects non-arrays and bad elements", () => {
    expect(ListOf(Tag).parse("nope").isErr).toBe(true);
    expect(ListOf(Tag).parse([1]).isErr).toBe(true);
  });

  it("is cached by inner reference", () => {
    expect(ListOf(Tag)).toBe(ListOf(Tag));
  });
});

// ── MapOf -> ImmutableHashMap ─────────────────────────────────────────────────

describe("MapOf returns ImmutableHashMap", () => {
  it("parses into an ImmutableHashMap", () => {
    const r = MapOf(Str, Str).parse({ "content-type": "application/json" });
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value.size).toBe(1);
      const got = r.value.get("content-type");
      expect(got.isSome).toBe(true);
      if (got.isSome) expect(got.value).toBe("application/json");
      expect(r.value.get("missing").isNone).toBe(true);
    }
  });

  it("rejects non-objects and bad values", () => {
    expect(MapOf(Str, Str).parse(null).isErr).toBe(true);
    expect(MapOf(Str, Str).parse({ k: 1 }).isErr).toBe(true);
  });

  it("is cached by inner references", () => {
    expect(MapOf(Str, Str)).toBe(MapOf(Str, Str));
  });
});

// ── Nested composers + immutable collections (v0.2 core-data fix) ─────────────

describe("composers nest with immutable-collection composers", () => {
  class Tag extends TypeDef("Tag", Schema.string) {}

  it("Struct with a ListOf field parses; field is an ImmutableList", () => {
    class Post extends Struct({ tags: ListOf(Tag), title: Str }) {}
    const r = Post.parse({ tags: ["a", "b"], title: "hi" });
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value.title).toBe("hi");
      expect(typeof r.value.tags.toMutable).toBe("function");
      expect(r.value.tags.toMutable()).toEqual(["a", "b"]);
    }
  });

  it("Struct with a MapOf field parses; field is an ImmutableHashMap", () => {
    class Cfg extends Struct({ headers: MapOf(Str, Str) }) {}
    const r = Cfg.parse({ headers: { "x-id": "1" } });
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value.headers.size).toBe(1);
      expect(r.value.headers.get("x-id").isSome).toBe(true);
    }
  });

  it("Struct with a DateTime field parses; field is a DateTimeValue", () => {
    class Event extends Struct({ at: DateTime }) {}
    const r = Event.parse({ at: "2026-05-22T10:00:00.000Z" });
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value.at).toBeInstanceOf(DateTimeValue);
      expect(r.value.at.toISO()).toBe("2026-05-22T10:00:00.000Z");
    }
  });

  it("Struct nested in Struct parses and exposes the inner record", () => {
    class Inner extends Struct({ name: Str }) {}
    class Outer extends Struct({ inner: Inner }) {}
    const r = Outer.parse({ inner: { name: "Ada" } });
    expect(r.isOk).toBe(true);
    if (r.isOk) expect(r.value.inner.name).toBe("Ada");
  });

  it("Vec(Vec(Int)) — frozen nested arrays support index access", () => {
    const r = Vec(Vec(Int)).parse([
      [1, 2],
      [3, 4],
    ]);
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value[0][1]).toBe(2);
      expect(r.value[1][0]).toBe(3);
      expect(Object.isFrozen(r.value)).toBe(true);
      expect(Object.isFrozen(r.value[0])).toBe(true);
    }
  });

  it("ListOf(ListOf(Int)) — nested immutable lists, .at() returns Option", () => {
    const r = ListOf(ListOf(Int)).parse([
      [1, 2],
      [3, 4],
    ]);
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value[0][1]).toBe(2); // inner list returned unwrapped
      const row = r.value.at(1);
      expect(row.isSome).toBe(true);
      if (row.isSome) expect(row.value.at(0).isSome && row.value.at(0).value).toBe(3);
    }
  });

  it("MapOf(Str, ListOf(Int)) exposes inner ImmutableList values", () => {
    const r = MapOf(Str, ListOf(Int)).parse({ a: [1, 2] });
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      const a = r.value.get("a");
      expect(a.isSome).toBe(true);
      if (a.isSome) expect(a.value.toMutable()).toEqual([1, 2]);
    }
  });

  it("still wraps plain-object fields as ImmutableRecord", () => {
    class Money extends TypeDef(
      "Money",
      Schema.object({ amount: Schema.number, currency: Schema.string }),
    ) {}
    class Wallet extends Struct({ balance: Money }) {}
    const r = Wallet.parse({ balance: { amount: 5, currency: "USD" } });
    expect(r.isOk).toBe(true);
    if (r.isOk) {
      expect(r.value.balance.amount).toBe(5);
      expect(() => {
        r.value.balance.amount = 9;
      }).toThrow();
    }
  });
});

describe("core data: Record/List hold pure-fx immutables as leaves", () => {
  it("Record can hold an ImmutableList field", () => {
    const rec = Record({ tags: List([1, 2]) });
    expect(rec.tags.toMutable()).toEqual([1, 2]);
  });

  it("Record can hold an ImmutableHashMap field", () => {
    const rec = Record({ m: HashMap.of([["a", 1]]) });
    expect(rec.m.get("a").isSome).toBe(true);
  });

  it("List of Lists supports index access", () => {
    const l = List([List([1]), List([2])]);
    expect(l[0][0]).toBe(1);
    expect(l[1].toMutable()).toEqual([2]);
  });
});

it("List index access wraps plain-object elements as immutable records", () => {
  const l = List([{ a: 1 }, { a: 2 }]);
  expect(l[0].a).toBe(1);
  expect(l[0]).toBe(l[0]); // cached: stable identity
  expect(() => {
    l[1].a = 9;
  }).toThrow();
});

it("isImmutable recognises both ImmutableList and ImmutableRecord", () => {
  expect(isImmutable(List([1, 2]))).toBe(true);
  expect(isImmutable(Record({ a: 1 }))).toBe(true);
  expect(isImmutable([1, 2])).toBe(false);
  expect(isImmutable({ a: 1 })).toBe(false);
  expect(isImmutable(null)).toBe(false);
});

// ── DateTimeValue: Immutable protocol + copy-on-write modifiers ───────────────

describe("DateTimeValue is an Immutable value with modifiers", () => {
  const t = DateTimeValue.fromEpochMillis(1_700_000_000_000);

  it("carries the brand, toJSON, and a fresh-Date toMutable", () => {
    expect(Immutable.is(t)).toBe(true);
    expect(t.toJSON()).toBe("2023-11-14T22:13:20.000Z");
    const d = t.toMutable();
    expect(d instanceof Date).toBe(true);
    d.setFullYear(2000); // mutate the copy
    expect(t.toEpochMillis()).toBe(1_700_000_000_000); // source unchanged
    expect(t.toMutable()).not.toBe(t.toMutable()); // fresh each call
  });

  it("plus/minus/withEpoch* return new values, original unchanged", () => {
    const t2 = t.plus(Duration.hours(1));
    expect(t2.toEpochMillis()).toBe(1_700_000_000_000 + 3_600_000);
    expect(t.toEpochMillis()).toBe(1_700_000_000_000);
    expect(t.minus(Duration.hours(1)).toEpochMillis()).toBe(1_700_000_000_000 - 3_600_000);
    expect(t.withEpochMillis(0).toEpochMillis()).toBe(0);
    expect(t.withEpochNanos(5n).epochNanos).toBe(5n);
  });

  it("equals returns false for non-DateTimeValue operands", () => {
    expect(t.equals(t)).toBe(true);
    expect(t.equals(123)).toBe(false);
    expect(t.equals(null)).toBe(false);
  });
});
