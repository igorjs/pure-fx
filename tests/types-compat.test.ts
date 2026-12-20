// SPDX-License-Identifier: Apache-2.0

import { Float32, Int64, Match, Ok, P, ResultAsync, type Task } from "../dist/index.js";

type Input =
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "text"; readonly value: string };
declare const input: Input;

const result: number | string = Match(input)
  .with({ kind: "number", value: P.number }, value => value.value)
  .with({ kind: "text", value: P.string }, value => value.value)
  .exhaustive();

const syncResult = Ok(1).andThen(value => Ok(value + 1));
const sync: number = syncResult.isOk ? syncResult.value : 0;
const asyncResult: ResultAsync<number, never> = ResultAsync.fromSafePromise(Promise.resolve(1));
const task: Task<number, never> = asyncResult.toTask();
const parsedInt64 = Int64.parse(9_223_372_036_854_775_807n);
const int64: bigint = parsedInt64.isOk ? parsedInt64.value : 0n;
const parsedFloat32 = Float32.parse(1.25);
const float32: number = parsedFloat32.isOk ? parsedFloat32.value : 0;

void [result, sync, task, int64, float32];
