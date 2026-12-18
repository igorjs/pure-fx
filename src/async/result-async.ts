// Copyright 2026 igorjs. SPDX-License-Identifier: Apache-2.0

import type { Result } from "../core/result.js";
import { castErr, castOk, Err, Ok } from "../core/result.js";
import { Task } from "./task.js";

/** Promise-backed Result with chaining methods and PromiseLike interop. */
export class ResultAsync<T, E> implements PromiseLike<Result<T, E>> {
  private constructor(private readonly promise: Promise<Result<T, E>>) {}

  static fromResult<T, E>(result: Result<T, E>): ResultAsync<T, E> {
    return new ResultAsync(Promise.resolve(result));
  }

  static fromSafePromise<T>(promise: PromiseLike<T>): ResultAsync<T, never> {
    return new ResultAsync(Promise.resolve(promise).then(value => Ok(value)));
  }

  static fromPromise<T, E>(
    promise: PromiseLike<T>,
    onError: (error: unknown) => E,
  ): ResultAsync<T, E> {
    return new ResultAsync(
      Promise.resolve(promise).then(
        value => Ok(value),
        error => Err(onError(error)),
      ),
    );
  }

  static fromTask<T, E>(task: Task<T, E>): ResultAsync<T, E> {
    return new ResultAsync(task.run());
  }

  static fromThrowable<A extends readonly unknown[], T, E = unknown>(
    fn: (...args: A) => PromiseLike<T>,
    onError?: (error: unknown) => E,
  ): (...args: A) => ResultAsync<T, E> {
    return (...args) => {
      let promise: PromiseLike<T>;
      try {
        promise = fn(...args);
      } catch (error) {
        return ResultAsync.fromResult(Err(onError ? onError(error) : (error as E)));
      }
      return onError
        ? ResultAsync.fromPromise(promise, onError)
        : ResultAsync.fromPromise(promise, error => error as E);
    };
  }

  map<U>(fn: (value: T) => U): ResultAsync<U, E> {
    return new ResultAsync(
      this.promise.then(result => (result.isOk ? Ok(fn(result.value)) : castErr(result))),
    );
  }

  mapErr<F>(fn: (error: E) => F): ResultAsync<T, F> {
    return new ResultAsync(
      this.promise.then(result => (result.isErr ? Err(fn(result.error)) : castOk(result))),
    );
  }

  andThen<U, F>(fn: (value: T) => Result<U, F> | ResultAsync<U, F>): ResultAsync<U, E | F> {
    const promise = this.promise.then(async result => {
      if (result.isErr) return castErr(result);
      const next = fn(result.value);
      return next instanceof ResultAsync ? next.toPromise() : next;
    });
    return new ResultAsync<U, E | F>(promise as Promise<Result<U, E | F>>);
  }

  flatMap<U, F>(fn: (value: T) => Result<U, F> | ResultAsync<U, F>): ResultAsync<U, E | F> {
    return this.andThen(fn);
  }

  orElse<U, F>(fn: (error: E) => Result<U, F> | ResultAsync<U, F>): ResultAsync<T | U, F> {
    const promise = this.promise.then(async result => {
      if (result.isOk) return castOk(result);
      const recovered = fn(result.error);
      return recovered instanceof ResultAsync ? recovered.toPromise() : recovered;
    });
    return new ResultAsync<T | U, F>(promise as Promise<Result<T | U, F>>);
  }

  match<U>(onOk: (value: T) => U, onErr: (error: E) => U): Promise<U> {
    return this.promise.then(result => result.match({ Ok: onOk, Err: onErr }));
  }

  unwrapOr<U>(fallback: U): Promise<T | U> {
    return this.promise.then(result => (result.isOk ? result.value : fallback));
  }

  toPromise(): Promise<Result<T, E>> {
    return this.promise;
  }

  toTask(): Task<T, E> {
    return Task(() => this.promise);
  }

  then<TResult1 = Result<T, E>, TResult2 = never>(
    onfulfilled?: ((value: Result<T, E>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.promise.then(onfulfilled, onrejected);
  }
}

/** Wrap a PromiseLike and map a rejection to a typed error. */
export const fromPromise = <T, E>(
  promise: PromiseLike<T>,
  onError: (error: unknown) => E,
): ResultAsync<T, E> => ResultAsync.fromPromise(promise, onError);

/** Wrap a PromiseLike that the caller guarantees cannot reject. */
export const fromSafePromise = <T>(promise: PromiseLike<T>): ResultAsync<T, never> =>
  ResultAsync.fromSafePromise(promise);

/** Build an async function that converts thrown values and rejections to Err. */
export const fromThrowable = <A extends readonly unknown[], T, E = unknown>(
  fn: (...args: A) => PromiseLike<T>,
  onError?: (error: unknown) => E,
): ((...args: A) => ResultAsync<T, E>) => ResultAsync.fromThrowable(fn, onError);
