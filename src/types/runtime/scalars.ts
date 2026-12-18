// Copyright 2026 igorjs. SPDX-License-Identifier: Apache-2.0

/**
 * @module types/runtime/scalars
 *
 * JS-native primitive types branded as {@link TypeDef} classes.
 *
 * Each export is a one-liner over an existing {@link Schema} primitive.
 * They earn their place by giving the JS primitives a distinct name and
 * a uniform `parse`/`new`/`validate`/`is`/`unsafe` surface so users can
 * extend them without writing the boilerplate themselves:
 *
 * ```ts
 * class Username extends Str {}   // adds compile-time distinctness
 * class Score extends Int {}
 * ```
 *
 * Application-specific types (Email, Uuid, Url, etc.) are NOT in the
 * catalogue: they are one-line user-side definitions, e.g.
 * `class Email extends TypeDef('Email', Schema.email) {}`.
 */

import { Schema } from "../../data/schema.js";
import { TypeDef, type TypeDefClass } from "../type-def.js";

// Why: JSR requires the superclass to be a typed variable, not a call.
const StrBase: TypeDefClass<"Str", string> = TypeDef("Str", Schema.string);

/**
 * Any JS `string` value.
 *
 * @example
 * ```ts
 * class Title extends Str {}
 * Title.parse('Hello');  // Ok
 * Title.parse(42);       // Err
 * ```
 */
export class Str extends StrBase {}

// Why: JSR requires the superclass to be a typed variable, not a call.
const NumBase: TypeDefClass<"Num", number> = TypeDef("Num", Schema.number);

/**
 * Any finite JS `number` value. Use the bounded integer and float types
 * when a protocol or storage format needs a specific numeric range.
 *
 * @deprecated Prefer `Float64` for the finite JS number range or a fixed-width
 * integer type when a protocol specifies integer bounds.
 *
 * @example
 * ```ts
 * Num.parse(1.5);    // Ok
 * Num.parse(Infinity); // Err
 * ```
 */
export class Num extends NumBase {}

// Why: JSR requires the superclass to be a typed variable, not a call.
const int32Schema = Schema.int.refine(
  n => n >= -2_147_483_648 && n <= 2_147_483_647,
  "signed 32-bit integer",
);
const IntBase: TypeDefClass<"Int", number> = TypeDef("Int", int32Schema);

/**
 * Alias for a signed 32-bit integer, represented as a JS `number`.
 *
 * @example
 * ```ts
 * Int.parse(42);     // Ok
 * Int.parse(1.5);    // Err
 * ```
 */
export class Int extends IntBase {}

// Why: JSR requires the superclass to be a typed variable, not a call.
const uint32Schema = Schema.int.refine(
  n => n >= 0 && n <= 4_294_967_295,
  "unsigned 32-bit integer",
);
const UIntBase: TypeDefClass<"UInt", number> = TypeDef("UInt", uint32Schema);

/**
 * Alias for an unsigned 32-bit integer, represented as a JS `number`.
 *
 * @example
 * ```ts
 * UInt.parse(0);     // Ok
 * UInt.parse(-1);    // Err
 * ```
 */
export class UInt extends UIntBase {}

const int8Schema = Schema.int.refine(n => n >= -128 && n <= 127, "signed 8-bit integer");
const int16Schema = Schema.int.refine(n => n >= -32_768 && n <= 32_767, "signed 16-bit integer");
const uint8Schema = Schema.int.refine(n => n >= 0 && n <= 255, "unsigned 8-bit integer");
const uint16Schema = Schema.int.refine(n => n >= 0 && n <= 65_535, "unsigned 16-bit integer");
const int64Schema = Schema.guard(
  (value): value is bigint =>
    typeof value === "bigint" && value >= -(1n << 63n) && value <= (1n << 63n) - 1n,
  "signed 64-bit bigint",
);
const uint64Schema = Schema.guard(
  (value): value is bigint => typeof value === "bigint" && value >= 0n && value <= (1n << 64n) - 1n,
  "unsigned 64-bit bigint",
);
const float32Schema = Schema.number.refine(
  value => Math.abs(value) <= 3.4028234663852886e38,
  "finite Float32 range",
);
const float64Schema = Schema.number;

const Int8Base: TypeDefClass<"Int8", number> = TypeDef("Int8", int8Schema);
const Int16Base: TypeDefClass<"Int16", number> = TypeDef("Int16", int16Schema);
const Int32Base: TypeDefClass<"Int32", number> = TypeDef("Int32", int32Schema);
const Int64Base: TypeDefClass<"Int64", bigint> = TypeDef("Int64", int64Schema);
const UInt8Base: TypeDefClass<"UInt8", number> = TypeDef("UInt8", uint8Schema);
const UInt16Base: TypeDefClass<"UInt16", number> = TypeDef("UInt16", uint16Schema);
const UInt32Base: TypeDefClass<"UInt32", number> = TypeDef("UInt32", uint32Schema);
const UInt64Base: TypeDefClass<"UInt64", bigint> = TypeDef("UInt64", uint64Schema);
const Float32Base: TypeDefClass<"Float32", number> = TypeDef("Float32", float32Schema);
const Float64Base: TypeDefClass<"Float64", number> = TypeDef("Float64", float64Schema);

export class Int8 extends Int8Base {}
export class Int16 extends Int16Base {}
export class Int32 extends Int32Base {}
export class Int64 extends Int64Base {}
export class UInt8 extends UInt8Base {}
export class UInt16 extends UInt16Base {}
export class UInt32 extends UInt32Base {}
export class UInt64 extends UInt64Base {}
export class Float32 extends Float32Base {}
export class Float64 extends Float64Base {}

// Why: JSR requires the superclass to be a typed variable, not a call.
const BoolBase: TypeDefClass<"Bool", boolean> = TypeDef("Bool", Schema.boolean);

/**
 * Any JS `boolean` value.
 *
 * @example
 * ```ts
 * Bool.parse(true);  // Ok
 * Bool.parse(1);     // Err  (not coerced)
 * ```
 */
export class Bool extends BoolBase {}

// Why: JSR requires the superclass to be a typed variable, not a call.
const BytesBase: TypeDefClass<"Bytes", Uint8Array> = TypeDef(
  "Bytes",
  Schema.guard((v): v is Uint8Array => v instanceof Uint8Array, "Uint8Array"),
);

/**
 * A `Uint8Array` instance. Node `Buffer` is accepted because it extends
 * `Uint8Array`; `ArrayBuffer` is rejected.
 *
 * @example
 * ```ts
 * Bytes.parse(new Uint8Array([1, 2, 3]));   // Ok
 * Bytes.parse(new ArrayBuffer(8));           // Err
 * ```
 */
export class Bytes extends BytesBase {}

// Why: JSR requires the superclass to be a typed variable, not a call.
const NilBase: TypeDefClass<"Nil", null> = TypeDef(
  "Nil",
  Schema.guard((v): v is null => v === null, "null"),
);

/**
 * Strictly the literal value `null`. Use this when a field must be `null`
 * (not merely absent). For optional fields, prefer `Schema.optional()` or
 * `Maybe(T)`.
 *
 * @example
 * ```ts
 * Nil.parse(null);       // Ok
 * Nil.parse(undefined);  // Err
 * Nil.parse(0);          // Err
 * ```
 */
export class Nil extends NilBase {}
