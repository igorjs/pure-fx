// Copyright 2026 igorjs. SPDX-License-Identifier: Apache-2.0

const wildcard = Symbol("pattern wildcard");
const patternGuard = Symbol("pattern guard");

interface GuardPattern<T> {
  readonly [patternGuard]: (value: unknown) => value is T;
}

type AnyPattern =
  | typeof wildcard
  | GuardPattern<unknown>
  | string
  | number
  | boolean
  | bigint
  | symbol
  | null
  | undefined
  | object;

type Pattern<T> = T extends readonly (infer U)[]
  ? typeof wildcard | GuardPattern<unknown> | readonly Pattern<U>[] | T
  : T extends object
    ? typeof wildcard | GuardPattern<unknown> | T | { readonly [K in keyof T]?: Pattern<T[K]> }
    : T | typeof wildcard | GuardPattern<unknown>;

type Matches<T, P> = T extends unknown
  ? P extends typeof wildcard
    ? T
    : P extends GuardPattern<infer U>
      ? Extract<T, U>
      : P extends readonly unknown[]
        ? T extends readonly unknown[]
          ? P extends readonly unknown[]
            ? false extends {
                [K in keyof P]-?: K extends keyof T
                  ? [Matches<T[K], P[K]>] extends [never]
                    ? false
                    : true
                  : false;
              }[keyof P]
              ? never
              : P["length"] extends T["length"]
                ? Narrow<T, P>
                : never
            : never
          : never
        : P extends object
          ? T extends object
            ? false extends {
                [K in keyof P]-?: K extends keyof T
                  ? [Matches<T[K], P[K]>] extends [never]
                    ? false
                    : true
                  : false;
              }[keyof P]
              ? never
              : Narrow<T, P>
            : never
          : T extends P
            ? T
            : never
  : never;

type Narrow<T, P> = T extends unknown
  ? P extends typeof wildcard
    ? T
    : P extends GuardPattern<infer U>
      ? Extract<T, U>
      : P extends readonly unknown[]
        ? T extends readonly unknown[]
          ? P extends readonly unknown[]
            ? { readonly [K in keyof P]: K extends keyof T ? Narrow<T[K], P[K]> : never }
            : never
          : never
        : P extends object
          ? T extends object
            ? { [K in keyof T]: K extends keyof P ? Narrow<T[K], P[K]> : T[K] }
            : never
          : T extends P
            ? T
            : never
  : never;

type Remaining<T, P> = T extends unknown
  ? Matches<T, P> extends never
    ? T
    : P extends typeof wildcard
      ? never
      : P extends GuardPattern<infer U>
        ? Exclude<T, U>
        : P extends readonly unknown[]
          ? T extends readonly unknown[]
            ? P extends readonly unknown[]
              ? P["length"] extends T["length"]
                ? {
                    [K in Extract<keyof P, `${number}`>]: K extends keyof T
                      ? Remaining<T[K], P[K]> extends infer R
                        ? [R] extends [never]
                          ? never
                          : { [I in keyof T]: I extends K ? R : T[I] }
                        : never
                      : never;
                  }[Extract<keyof P, `${number}`>]
                : T
              : T
            : T
          : P extends object
            ? T extends object
              ? {
                  [K in keyof P]: K extends keyof T
                    ? Remaining<T[K], P[K]> extends infer R
                      ? [R] extends [never]
                        ? never
                        : { [I in keyof T]: I extends K ? R : T[I] }
                      : never
                    : T;
                }[keyof P]
              : T
            : Exclude<T, P>
  : never;

/** Pattern helpers for nested object and array matching. */
export const P = {
  _: wildcard,
  when: <T>(predicate: (value: unknown) => value is T): GuardPattern<T> =>
    Object.freeze({ [patternGuard]: predicate }),
  string: Object.freeze({
    [patternGuard]: (value: unknown): value is string => typeof value === "string",
  }),
  number: Object.freeze({
    [patternGuard]: (value: unknown): value is number => typeof value === "number",
  }),
  boolean: Object.freeze({
    [patternGuard]: (value: unknown): value is boolean => typeof value === "boolean",
  }),
  bigint: Object.freeze({
    [patternGuard]: (value: unknown): value is bigint => typeof value === "bigint",
  }),
  array: <T>(pattern: Pattern<T>): GuardPattern<readonly T[]> =>
    Object.freeze({
      [patternGuard]: (value: unknown): value is readonly T[] =>
        Array.isArray(value) && value.every(item => matchesPattern(item, pattern)),
    }),
};

interface PatternArm {
  readonly kind: "pattern";
  readonly pattern: AnyPattern;
  readonly handler: (value: unknown) => unknown;
}

interface WhenArm {
  readonly kind: "when";
  readonly predicate: (value: unknown) => boolean;
  readonly handler: (value: unknown) => unknown;
}

type Arm = PatternArm | WhenArm;

interface MatchBuilder<T, R> {
  with<P extends Pattern<T>, U>(
    pattern: P,
    handler: (value: Narrow<T, P>) => U,
  ): MatchBuilder<Remaining<T, P>, R | U>;
  when<U>(predicate: (value: T) => boolean, handler: (value: T) => U): MatchBuilder<T, R | U>;
  otherwise<U>(handler: (value: T) => U): R | U;
  exhaustive(...args: [T] extends [never] ? [] : [unhandled: never]): R;
}

const matchesPattern = (value: unknown, pattern: unknown): boolean => {
  if (pattern === wildcard) return true;
  if (pattern !== null && typeof pattern === "object" && patternGuard in pattern) {
    return (pattern as GuardPattern<unknown>)[patternGuard](value);
  }
  if (Object.is(value, pattern)) return true;
  if (Array.isArray(pattern)) {
    return (
      Array.isArray(value) &&
      value.length === pattern.length &&
      pattern.every((item, index) => matchesPattern(value[index], item))
    );
  }
  if (pattern !== null && typeof pattern === "object") {
    if (value === null || typeof value !== "object") return false;
    return Object.keys(pattern).every(
      key =>
        key in value &&
        matchesPattern(
          (value as Record<string, unknown>)[key],
          (pattern as Record<string, unknown>)[key],
        ),
    );
  }
  return false;
};

const tryMatch = (
  value: unknown,
  arms: readonly Arm[],
): { readonly matched: true; readonly result: unknown } | null => {
  for (const arm of arms) {
    if (arm.kind === "pattern" ? matchesPattern(value, arm.pattern) : arm.predicate(value)) {
      return { matched: true, result: arm.handler(value) };
    }
  }
  return null;
};

const createBuilder = <T, R>(value: unknown, arms: readonly Arm[]): MatchBuilder<T, R> => ({
  with<P extends Pattern<T>, U>(pattern: P, handler: (value: Narrow<T, P>) => U) {
    const arm: PatternArm = {
      kind: "pattern",
      pattern: pattern as AnyPattern,
      handler: handler as (value: unknown) => unknown,
    };
    return createBuilder<Remaining<T, P>, R | U>(value, [...arms, arm]);
  },

  when<U>(predicate: (value: T) => boolean, handler: (value: T) => U) {
    const arm: WhenArm = {
      kind: "when",
      predicate: predicate as (value: unknown) => boolean,
      handler: handler as (value: unknown) => unknown,
    };
    return createBuilder<T, R | U>(value, [...arms, arm]);
  },

  otherwise<U>(handler: (value: T) => U): R | U {
    const result = tryMatch(value, arms);
    return result === null ? handler(value as T) : (result.result as R | U);
  },

  exhaustive(..._args: [T] extends [never] ? [] : [unhandled: never]): R {
    const result = tryMatch(value, arms);
    if (result !== null) return result.result as R;
    throw new TypeError(`Match.exhaustive: no pattern matched ${JSON.stringify(value)}`);
  },
});

/** Begin a type-aware pattern match with `.with`, `.when`, and `.exhaustive`. */
export const Match = <T>(value: T): MatchBuilder<T, never> => createBuilder(value, []);
