// Copyright 2026 igorjs. SPDX-License-Identifier: Apache-2.0

/**
 * @module types/runtime
 *
 * Barrel for the TypeDef catalogue.
 *
 * Re-exports primitive validators, the `DateTime` instant primitive, and
 * generic composers (`Vec`, `Pair`, `Tuple`, `Dict`, `Maybe`, `Either`, `Struct`).
 */

export {
  Dict,
  Either,
  type EitherValue,
  ListOf,
  MapOf,
  Maybe,
  Pair,
  Struct,
  Tuple,
  Vec,
} from "./composers.js";
export { DateTime, DateTimeValue, type TemporalInstant } from "./date-time.js";
export {
  Bool,
  Bytes,
  Float32,
  Float64,
  Int,
  Int8,
  Int16,
  Int32,
  Int64,
  Nil,
  Num,
  Str,
  UInt,
  UInt8,
  UInt16,
  UInt32,
  UInt64,
} from "./scalars.js";
