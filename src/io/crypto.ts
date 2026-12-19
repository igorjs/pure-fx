// Copyright 2026 igorjs. SPDX-License-Identifier: Apache-2.0

/**
 * @module io/crypto
 *
 * Batteries-included wrapper for the Web Crypto API (globalThis.crypto).
 *
 * Covers the full Web Crypto surface: hashing, HMAC, symmetric encryption
 * (AES-GCM/CBC), asymmetric signing (ECDSA, RSA-PSS), asymmetric encryption
 * (RSA-OAEP), key derivation (PBKDF2, HKDF), key exchange (ECDH), key
 * management (generate, import, export, wrap, unwrap), and random generation.
 *
 * Most async operations return TaskLike and sync fallible operations return
 * Result. UUID v5 returns ResultAsync because its Web Crypto digest is async.
 * Uses web standard APIs available in Node 22+ and Bun.
 */

import { ResultAsync } from "../async/result-async.js";
import { makeTask, type TaskLike } from "../async/task-like.js";
import type { Result } from "../core/result.js";
import { Err, Ok } from "../core/result.js";
import { ErrType, type ErrTypeConstructor } from "../types/error.js";
import {
  UUIDv1,
  UUIDv2,
  UUIDv3,
  UUIDv4,
  type UUIDv4Value,
  UUIDv5,
  UUIDv6,
  UUIDv7,
  UUIDv8,
} from "../types/runtime/uuid.js";
import {
  generateUUIDv1,
  generateUUIDv2,
  generateUUIDv3,
  generateUUIDv4,
  generateUUIDv5,
  generateUUIDv6,
  generateUUIDv7,
  generateUUIDv8,
  type UUIDTimeOptions,
  type UUIDv2Options,
  type UUIDv8Options,
} from "./uuid-generator.js";

// ── Error types ─────────────────────────────────────────────────────────────

/** Cryptographic operation failed. */
export const CryptoError: ErrTypeConstructor<"CryptoError", string> = ErrType("CryptoError");

// ── Structural types for Web Crypto API ─────────────────────────────────────
// Why: tsconfig uses "lib": ["es2024"] without DOM types. Access crypto
// structurally to avoid requiring @types/node or DOM lib.

type HashAlgorithm = "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";
type AesLength = 128 | 192 | 256;
type NamedCurve = "P-256" | "P-384" | "P-521";
type KeyFormat = "raw" | "jwk" | "pkcs8" | "spki";
type KeyUsage =
  | "encrypt"
  | "decrypt"
  | "sign"
  | "verify"
  | "deriveKey"
  | "deriveBits"
  | "wrapKey"
  | "unwrapKey";

/** Structural descriptor for a Web Crypto key. */
export interface CryptoKeyDescriptor {
  /** Key type (e.g. "public", "private", "secret"). */
  readonly type: string;
  /** Whether the key material can be exported. */
  readonly extractable: boolean;
  /** Algorithm parameters associated with the key. */
  readonly algorithm: Record<string, unknown>;
  /** Permitted operations for this key. */
  readonly usages: readonly string[];
}

/** Structural descriptor for an asymmetric key pair. */
export interface CryptoKeyPairDescriptor {
  /** The public key of the pair. */
  readonly publicKey: CryptoKeyDescriptor;
  /** The private key of the pair. */
  readonly privateKey: CryptoKeyDescriptor;
}

/** Parameters for Argon2 key derivation on runtimes that implement it. */
export interface Argon2Options {
  /** Argon2 variant. Defaults to Argon2id. */
  readonly variant?: "Argon2d" | "Argon2i" | "Argon2id";
  /** Memory cost in kibibytes. */
  readonly memoryKiB: number;
  /** Number of iterations. */
  readonly passes: number;
  /** Degree of parallelism. */
  readonly parallelism: number;
  /** Requested output length in bits. */
  readonly bits: number;
  /** Optional associated data. */
  readonly associatedData?: Uint8Array;
  /** Optional secret value. */
  readonly secretValue?: Uint8Array;
  /** Argon2 version. Defaults to 19. */
  readonly version?: number;
}

/** Options for key generation and import. Keys are non-extractable by default. */
export interface CryptoKeyOptions {
  readonly extractable?: boolean;
}

/** UUID v1/v6 generation settings. Defaults use the current time and random node state. */
export type { UUIDTimeOptions, UUIDv2Options, UUIDv8Options } from "./uuid-generator.js";

interface SubtleCrypto {
  digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
  sign(
    algorithm: string | Record<string, unknown>,
    key: CryptoKeyDescriptor,
    data: Uint8Array,
  ): Promise<ArrayBuffer>;
  verify(
    algorithm: string | Record<string, unknown>,
    key: CryptoKeyDescriptor,
    signature: Uint8Array,
    data: Uint8Array,
  ): Promise<boolean>;
  encrypt(
    algorithm: Record<string, unknown>,
    key: CryptoKeyDescriptor,
    data: Uint8Array,
  ): Promise<ArrayBuffer>;
  decrypt(
    algorithm: Record<string, unknown>,
    key: CryptoKeyDescriptor,
    data: Uint8Array,
  ): Promise<ArrayBuffer>;
  generateKey(
    algorithm: Record<string, unknown>,
    extractable: boolean,
    keyUsages: readonly KeyUsage[],
  ): Promise<CryptoKeyDescriptor | CryptoKeyPairDescriptor>;
  importKey(
    format: KeyFormat | "raw-secret",
    keyData: Uint8Array | Record<string, unknown>,
    algorithm: string | Record<string, unknown>,
    extractable: boolean,
    keyUsages: readonly KeyUsage[],
  ): Promise<CryptoKeyDescriptor>;
  exportKey(
    format: KeyFormat,
    key: CryptoKeyDescriptor,
  ): Promise<ArrayBuffer | Record<string, unknown>>;
  deriveBits(
    algorithm: Record<string, unknown>,
    baseKey: CryptoKeyDescriptor,
    length: number,
  ): Promise<ArrayBuffer>;
  wrapKey(
    format: KeyFormat,
    key: CryptoKeyDescriptor,
    wrappingKey: CryptoKeyDescriptor,
    wrapAlgorithm: Record<string, unknown>,
  ): Promise<ArrayBuffer>;
  unwrapKey(
    format: KeyFormat,
    wrappedKey: Uint8Array,
    unwrappingKey: CryptoKeyDescriptor,
    unwrapAlgorithm: Record<string, unknown>,
    unwrappedKeyAlgorithm: string | Record<string, unknown>,
    extractable: boolean,
    keyUsages: readonly KeyUsage[],
  ): Promise<CryptoKeyDescriptor>;
}

interface WebCrypto {
  randomUUID(): string;
  getRandomValues(array: Uint8Array): Uint8Array;
  readonly subtle: SubtleCrypto;
}

/** Access globalThis.crypto structurally. */
const getCrypto = (): WebCrypto => (globalThis as unknown as { crypto: WebCrypto }).crypto;

// ── Helpers ─────────────────────────────────────────────────────────────────

const toBytes = (data: string | Uint8Array): Uint8Array =>
  typeof data === "string" ? new TextEncoder().encode(data) : data;

const toHex = (bytes: Uint8Array): string => {
  const hex: string[] = [];
  for (const b of bytes) {
    hex.push(b.toString(16).padStart(2, "0"));
  }
  return hex.join("");
};

const wrapErr = (e: unknown): ErrType<"CryptoError"> =>
  CryptoError(e instanceof Error ? e.message : String(e));

const cryptoTask = <T>(fn: () => Promise<T>): TaskLike<T, ErrType<"CryptoError">> =>
  makeTask(async () => {
    try {
      return Ok(await fn());
    } catch (e) {
      return Err(wrapErr(e));
    }
  });

const cryptoResult = <T>(fn: () => T): Result<T, ErrType<"CryptoError">> => {
  try {
    return Ok(fn());
  } catch (e) {
    return Err(wrapErr(e));
  }
};

const cryptoAsyncResult = <T>(fn: () => Promise<T>): ResultAsync<T, ErrType<"CryptoError">> =>
  ResultAsync.fromPromise(Promise.resolve().then(fn), wrapErr);

const getCryptoRuntimeName = (): string => {
  const runtime = globalThis as unknown as {
    Bun?: unknown;
    process?: { version?: string };
    navigator?: unknown;
  };
  if (runtime.Bun !== undefined) return "Bun";
  if (runtime.process?.version !== undefined) return `Node.js ${runtime.process.version}`;
  if (runtime.navigator !== undefined) return "Web Crypto runtime";
  return "current runtime";
};

const deriveArgon2Bits = async (
  password: string | Uint8Array,
  salt: Uint8Array,
  options: Argon2Options,
): Promise<Uint8Array> => {
  const subtle = getCrypto().subtle;
  const variant = options.variant ?? "Argon2id";
  const subtleConstructor = (
    globalThis as unknown as {
      SubtleCrypto?: { supports?: (operation: string, algorithm: string) => boolean };
    }
  ).SubtleCrypto;
  const unsupported = () =>
    new Error(`${variant} is not implemented for the ${getCryptoRuntimeName()} runtime`);

  if (subtleConstructor?.supports?.("importKey", variant) === false) throw unsupported();

  try {
    const baseKey = await subtle.importKey("raw-secret", toBytes(password), variant, false, [
      "deriveBits",
    ]);
    const params = {
      name: variant,
      nonce: salt,
      memory: options.memoryKiB,
      passes: options.passes,
      parallelism: options.parallelism,
      ...(options.associatedData === undefined ? {} : { associatedData: options.associatedData }),
      ...(options.secretValue === undefined ? {} : { secretValue: options.secretValue }),
      version: options.version ?? 19,
    };
    return new Uint8Array(await subtle.deriveBits(params, baseKey, options.bits));
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "NotSupportedError" ||
        (error.name === "TypeError" &&
          ((error.message.includes("format") && error.message.includes("SubtleCrypto.importKey")) ||
            (error.message.includes("raw-secret") && error.message.includes("KeyFormat")))))
    ) {
      throw unsupported();
    }
    throw error;
  }
};

// ── Crypto ──────────────────────────────────────────────────────────────────

/**
 * Batteries-included cryptographic operations using the Web Crypto API.
 *
 * All methods use `globalThis.crypto` which is available in Node 22+
 * and Bun without any imports.
 *
 * @example
 * ```ts
 * // Random
 * Crypto.uuidV4().unwrap();
 * Crypto.uuidV1().unwrap();
 * Crypto.uuidV2({ localId: 42, domain: 0 }).unwrap();
 * Crypto.uuidV3(namespace, name).unwrap();
 * await Crypto.uuidV5(namespace, name);
 * Crypto.uuidV6().unwrap();
 * Crypto.uuidV7().unwrap();
 * Crypto.uuidV8({ customA: 1n, customB: 2, customC: 3n }).unwrap();
 * Crypto.randomBytes(32);                // Ok(Uint8Array[32])
 * Crypto.randomInt(1, 100);              // Ok(42)
 *
 * // Hashing
 * await Crypto.hash('SHA-256', 'hello').run();     // Ok(Uint8Array)
 * await Crypto.hashHex('SHA-256', 'hello').run();  // Ok('2cf24d...')
 *
 * // HMAC
 * const key = await Crypto.generateKey.hmac('SHA-256').run();
 * const sig = await Crypto.hmac.sign(key, 'hello').run();
 * await Crypto.hmac.verify(key, sig, 'hello').run();  // Ok(true)
 *
 * // AES-GCM
 * const aesKey = await Crypto.generateKey.aesGcm(256).run();
 * const encrypted = await Crypto.aesGcm.encrypt(aesKey, 'secret').run();
 * const decrypted = await Crypto.aesGcm.decrypt(aesKey, encrypted.iv, encrypted.data).run();
 * ```
 */
export const Crypto: {
  // ── Random ──
  /** Generate a random UUID v4 using Web Crypto. */
  readonly uuidV4: () => Result<UUIDv4Value, ErrType<"CryptoError">>;
  /** Generate a UUID v1 using a timestamp, clock sequence, and random node ID. */
  readonly uuidV1: (
    options?: UUIDTimeOptions,
  ) => Result<ReturnType<typeof UUIDv1.unsafe>, ErrType<"CryptoError">>;
  /** Generate a DCE Security UUID v2 from a local identifier and domain. */
  readonly uuidV2: (
    options: UUIDv2Options,
  ) => Result<ReturnType<typeof UUIDv2.unsafe>, ErrType<"CryptoError">>;
  /** Generate a deterministic name-based UUID v3 using MD5. MD5 is not for security. */
  readonly uuidV3: (
    namespace: string,
    name: string,
  ) => Result<ReturnType<typeof UUIDv3.unsafe>, ErrType<"CryptoError">>;
  /** Generate a deterministic name-based UUID v5 using SHA-1. SHA-1 is not for security. */
  readonly uuidV5: (
    namespace: string,
    name: string,
  ) => ResultAsync<ReturnType<typeof UUIDv5.unsafe>, ErrType<"CryptoError">>;
  /** Generate a UUID v6 using a reordered Gregorian timestamp. */
  readonly uuidV6: (
    options?: UUIDTimeOptions,
  ) => Result<ReturnType<typeof UUIDv6.unsafe>, ErrType<"CryptoError">>;
  /** Generate a Unix timestamp-based UUID v7. */
  readonly uuidV7: (
    timestamp?: number,
  ) => Result<ReturnType<typeof UUIDv7.unsafe>, ErrType<"CryptoError">>;
  /** Generate UUID v8 from custom RFC 9562 fields, using random values for omitted fields. */
  readonly uuidV8: (
    options?: UUIDv8Options,
  ) => Result<ReturnType<typeof UUIDv8.unsafe>, ErrType<"CryptoError">>;
  /** Generate cryptographically random bytes. */
  readonly randomBytes: (length: number) => Result<Uint8Array, ErrType<"CryptoError">>;
  /** Generate a random integer in [min, max) without modulo bias. */
  readonly randomInt: (min: number, max: number) => Result<number, ErrType<"CryptoError">>;

  // ── Hashing ──
  /** Hash data using a digest algorithm. */
  readonly hash: (
    algorithm: HashAlgorithm,
    data: string | Uint8Array,
  ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
  /** Hash data and return the result as a hex string. */
  readonly hashHex: (
    algorithm: HashAlgorithm,
    data: string | Uint8Array,
  ) => TaskLike<string, ErrType<"CryptoError">>;
  /** Compare two byte arrays. This operation has no constant-time guarantee. */
  readonly bytesEqual: (a: Uint8Array, b: Uint8Array) => boolean;
  /** @deprecated This operation is not constant-time. Use `bytesEqual` for ordinary equality. */
  readonly timingSafeEqual: (a: Uint8Array, b: Uint8Array) => boolean;

  // ── HMAC ──
  readonly hmac: {
    /** Sign data with an HMAC key. */
    readonly sign: (
      key: CryptoKeyDescriptor,
      data: string | Uint8Array,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
    /** Verify an HMAC signature. */
    readonly verify: (
      key: CryptoKeyDescriptor,
      signature: Uint8Array,
      data: string | Uint8Array,
    ) => TaskLike<boolean, ErrType<"CryptoError">>;
  };

  // ── AES-GCM ──
  readonly aesGcm: {
    /** Encrypt data with AES-GCM. Returns iv and ciphertext. */
    readonly encrypt: (
      key: CryptoKeyDescriptor,
      data: string | Uint8Array,
      additionalData?: Uint8Array,
    ) => TaskLike<{ readonly iv: Uint8Array; readonly data: Uint8Array }, ErrType<"CryptoError">>;
    /** Decrypt AES-GCM ciphertext. */
    readonly decrypt: (
      key: CryptoKeyDescriptor,
      iv: Uint8Array,
      data: Uint8Array,
      additionalData?: Uint8Array,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
  };

  // ── AES-CBC ──
  readonly aesCbc: {
    /** Encrypt data with AES-CBC. Returns iv and ciphertext. */
    readonly encrypt: (
      key: CryptoKeyDescriptor,
      data: string | Uint8Array,
    ) => TaskLike<{ readonly iv: Uint8Array; readonly data: Uint8Array }, ErrType<"CryptoError">>;
    /** Decrypt AES-CBC ciphertext. */
    readonly decrypt: (
      key: CryptoKeyDescriptor,
      iv: Uint8Array,
      data: Uint8Array,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
  };

  // ── ECDSA ──
  readonly ecdsa: {
    /** Sign data with an ECDSA private key. */
    readonly sign: (
      key: CryptoKeyDescriptor,
      data: string | Uint8Array,
      hash?: HashAlgorithm,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
    /** Verify an ECDSA signature with a public key. */
    readonly verify: (
      key: CryptoKeyDescriptor,
      signature: Uint8Array,
      data: string | Uint8Array,
      hash?: HashAlgorithm,
    ) => TaskLike<boolean, ErrType<"CryptoError">>;
  };

  // ── RSA-PSS ──
  readonly rsaPss: {
    /** Sign data with an RSA-PSS private key. */
    readonly sign: (
      key: CryptoKeyDescriptor,
      data: string | Uint8Array,
      saltLength?: number,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
    /** Verify an RSA-PSS signature with a public key. */
    readonly verify: (
      key: CryptoKeyDescriptor,
      signature: Uint8Array,
      data: string | Uint8Array,
      saltLength?: number,
    ) => TaskLike<boolean, ErrType<"CryptoError">>;
  };

  // ── RSA-OAEP ──
  readonly rsaOaep: {
    /** Encrypt data with an RSA-OAEP public key. */
    readonly encrypt: (
      key: CryptoKeyDescriptor,
      data: string | Uint8Array,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
    /** Decrypt data with an RSA-OAEP private key. */
    readonly decrypt: (
      key: CryptoKeyDescriptor,
      data: Uint8Array,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
  };

  // ── Key derivation ──
  readonly pbkdf2: {
    /** Derive key bits from a password using PBKDF2. */
    readonly deriveBits: (
      password: string | Uint8Array,
      salt: Uint8Array,
      iterations: number,
      hash: HashAlgorithm,
      bits: number,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
  };
  readonly hkdf: {
    /** Derive key bits using HKDF. */
    readonly deriveBits: (
      keyMaterial: Uint8Array,
      salt: Uint8Array,
      info: Uint8Array,
      hash: HashAlgorithm,
      bits: number,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
  };
  /** Argon2 derivation through a runtime's Web Crypto implementation, when available. */
  readonly argon2: {
    readonly deriveBits: (
      password: string | Uint8Array,
      salt: Uint8Array,
      options: Argon2Options,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
  };

  // ── ECDH ──
  readonly ecdh: {
    /** Derive shared secret bits from an ECDH private key and a public key. */
    readonly deriveBits: (
      privateKey: CryptoKeyDescriptor,
      publicKey: CryptoKeyDescriptor,
      bits: number,
    ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;
  };

  // ── Key management ──
  readonly generateKey: {
    /** Generate a non-extractable HMAC key unless extraction is requested. */
    readonly hmac: (
      hash: HashAlgorithm,
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyDescriptor, ErrType<"CryptoError">>;
    /** Generate an AES-GCM key. */
    readonly aesGcm: (
      length: AesLength,
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyDescriptor, ErrType<"CryptoError">>;
    /** Generate an AES-CBC key. */
    readonly aesCbc: (
      length: AesLength,
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyDescriptor, ErrType<"CryptoError">>;
    /** Generate an ECDSA key pair. */
    readonly ecdsa: (
      curve: NamedCurve,
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyPairDescriptor, ErrType<"CryptoError">>;
    /** Generate an RSA-PSS key pair. */
    readonly rsaPss: (
      modulusLength: number,
      hash: HashAlgorithm,
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyPairDescriptor, ErrType<"CryptoError">>;
    /** Generate an RSA-OAEP key pair. */
    readonly rsaOaep: (
      modulusLength: number,
      hash: HashAlgorithm,
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyPairDescriptor, ErrType<"CryptoError">>;
    /** Generate an ECDH key pair. */
    readonly ecdh: (
      curve: NamedCurve,
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyPairDescriptor, ErrType<"CryptoError">>;
  };

  readonly importKey: {
    /** Import a raw symmetric key. */
    readonly raw: (
      keyData: Uint8Array,
      algorithm: string | Record<string, unknown>,
      usages: readonly KeyUsage[],
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyDescriptor, ErrType<"CryptoError">>;
    /** Import a key from JWK format. */
    readonly jwk: (
      keyData: Record<string, unknown>,
      algorithm: string | Record<string, unknown>,
      usages: readonly KeyUsage[],
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyDescriptor, ErrType<"CryptoError">>;
    /** Import a key from PKCS8 format (private keys). */
    readonly pkcs8: (
      keyData: Uint8Array,
      algorithm: string | Record<string, unknown>,
      usages: readonly KeyUsage[],
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyDescriptor, ErrType<"CryptoError">>;
    /** Import a key from SPKI format (public keys). */
    readonly spki: (
      keyData: Uint8Array,
      algorithm: string | Record<string, unknown>,
      usages: readonly KeyUsage[],
      options?: CryptoKeyOptions,
    ) => TaskLike<CryptoKeyDescriptor, ErrType<"CryptoError">>;
  };

  /** Export a key to the specified format. */
  readonly exportKey: (
    format: KeyFormat,
    key: CryptoKeyDescriptor,
  ) => TaskLike<Uint8Array | Record<string, unknown>, ErrType<"CryptoError">>;

  /** Wrap a key with a wrapping key. */
  readonly wrapKey: (
    format: KeyFormat,
    key: CryptoKeyDescriptor,
    wrappingKey: CryptoKeyDescriptor,
    wrapAlgorithm: Record<string, unknown>,
  ) => TaskLike<Uint8Array, ErrType<"CryptoError">>;

  /** Unwrap a key with an unwrapping key. */
  readonly unwrapKey: (
    format: KeyFormat,
    wrappedKey: Uint8Array,
    unwrappingKey: CryptoKeyDescriptor,
    unwrapAlgorithm: Record<string, unknown>,
    unwrappedKeyAlgorithm: string | Record<string, unknown>,
    extractable: boolean,
    keyUsages: readonly KeyUsage[],
  ) => TaskLike<CryptoKeyDescriptor, ErrType<"CryptoError">>;
} = {
  // ── Random ──────────────────────────────────────────────────────────────

  uuidV4: () => cryptoResult(() => UUIDv4.unsafe(generateUUIDv4())),

  uuidV1: (options?: UUIDTimeOptions) => cryptoResult(() => UUIDv1.unsafe(generateUUIDv1(options))),
  uuidV2: (options: UUIDv2Options) => cryptoResult(() => UUIDv2.unsafe(generateUUIDv2(options))),
  uuidV3: (namespace: string, name: string) =>
    cryptoResult(() => UUIDv3.unsafe(generateUUIDv3(namespace, name))),
  uuidV5: (namespace: string, name: string) =>
    cryptoAsyncResult(async () => UUIDv5.unsafe(await generateUUIDv5(namespace, name))),
  uuidV6: (options?: UUIDTimeOptions) => cryptoResult(() => UUIDv6.unsafe(generateUUIDv6(options))),
  uuidV7: (timestamp?: number) => cryptoResult(() => UUIDv7.unsafe(generateUUIDv7(timestamp))),
  uuidV8: (options?: UUIDv8Options) => cryptoResult(() => UUIDv8.unsafe(generateUUIDv8(options))),

  randomBytes: (length: number): Result<Uint8Array, ErrType<"CryptoError">> => {
    try {
      return Ok(getCrypto().getRandomValues(new Uint8Array(length)));
    } catch (e) {
      return Err(wrapErr(e));
    }
  },

  randomInt: (min: number, max: number): Result<number, ErrType<"CryptoError">> => {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
      return Err(CryptoError("min and max must be safe integers"));
    }
    if (min >= max) return Err(CryptoError("min must be less than max"));
    try {
      const minValue = BigInt(min);
      const range = BigInt(max) - minValue;
      const bitCount = (range - 1n).toString(2).length;
      const bytesNeeded = Math.max(1, Math.ceil(bitCount / 8));
      const sampleSpace = 1n << BigInt(bytesNeeded * 8);
      const limit = sampleSpace - (sampleSpace % range);
      const bytes = new Uint8Array(bytesNeeded);
      let value: bigint;
      do {
        getCrypto().getRandomValues(bytes);
        value = 0n;
        for (const byte of bytes) {
          value = value * 256n + BigInt(byte);
        }
      } while (value >= limit);
      return Ok(Number(minValue + (value % range)));
    } catch (e) {
      return Err(wrapErr(e));
    }
  },

  // ── Hashing ─────────────────────────────────────────────────────────────

  hash: (algorithm: HashAlgorithm, data: string | Uint8Array) =>
    cryptoTask(async () => {
      const buffer = await getCrypto().subtle.digest(algorithm, toBytes(data));
      return new Uint8Array(buffer);
    }),

  hashHex: (algorithm: HashAlgorithm, data: string | Uint8Array) =>
    cryptoTask(async () => {
      const buffer = await getCrypto().subtle.digest(algorithm, toBytes(data));
      return toHex(new Uint8Array(buffer));
    }),

  bytesEqual: (a: Uint8Array, b: Uint8Array): boolean => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  },

  timingSafeEqual: (a: Uint8Array, b: Uint8Array): boolean => Crypto.bytesEqual(a, b),

  // ── HMAC ────────────────────────────────────────────────────────────────

  hmac: {
    sign: (key: CryptoKeyDescriptor, data: string | Uint8Array) =>
      cryptoTask(async () => {
        const buffer = await getCrypto().subtle.sign("HMAC", key, toBytes(data));
        return new Uint8Array(buffer);
      }),
    verify: (key: CryptoKeyDescriptor, signature: Uint8Array, data: string | Uint8Array) =>
      cryptoTask(() => getCrypto().subtle.verify("HMAC", key, signature, toBytes(data))),
  },

  // ── AES-GCM ─────────────────────────────────────────────────────────────

  aesGcm: {
    encrypt: (key: CryptoKeyDescriptor, data: string | Uint8Array, additionalData?: Uint8Array) =>
      cryptoTask(async () => {
        const iv = getCrypto().getRandomValues(new Uint8Array(12));
        const algo: Record<string, unknown> = { name: "AES-GCM", iv };
        if (additionalData) algo["additionalData"] = additionalData;
        const buffer = await getCrypto().subtle.encrypt(algo, key, toBytes(data));
        return { iv, data: new Uint8Array(buffer) } as const;
      }),
    decrypt: (
      key: CryptoKeyDescriptor,
      iv: Uint8Array,
      data: Uint8Array,
      additionalData?: Uint8Array,
    ) =>
      cryptoTask(async () => {
        const algo: Record<string, unknown> = { name: "AES-GCM", iv };
        if (additionalData) algo["additionalData"] = additionalData;
        const buffer = await getCrypto().subtle.decrypt(algo, key, data);
        return new Uint8Array(buffer);
      }),
  },

  // ── AES-CBC ─────────────────────────────────────────────────────────────

  aesCbc: {
    encrypt: (key: CryptoKeyDescriptor, data: string | Uint8Array) =>
      cryptoTask(async () => {
        const iv = getCrypto().getRandomValues(new Uint8Array(16));
        const buffer = await getCrypto().subtle.encrypt(
          { name: "AES-CBC", iv },
          key,
          toBytes(data),
        );
        return { iv, data: new Uint8Array(buffer) } as const;
      }),
    decrypt: (key: CryptoKeyDescriptor, iv: Uint8Array, data: Uint8Array) =>
      cryptoTask(async () => {
        const buffer = await getCrypto().subtle.decrypt({ name: "AES-CBC", iv }, key, data);
        return new Uint8Array(buffer);
      }),
  },

  // ── ECDSA ───────────────────────────────────────────────────────────────

  ecdsa: {
    sign: (key: CryptoKeyDescriptor, data: string | Uint8Array, hash: HashAlgorithm = "SHA-256") =>
      cryptoTask(async () => {
        const buffer = await getCrypto().subtle.sign(
          { name: "ECDSA", hash: { name: hash } },
          key,
          toBytes(data),
        );
        return new Uint8Array(buffer);
      }),
    verify: (
      key: CryptoKeyDescriptor,
      signature: Uint8Array,
      data: string | Uint8Array,
      hash: HashAlgorithm = "SHA-256",
    ) =>
      cryptoTask(() =>
        getCrypto().subtle.verify(
          { name: "ECDSA", hash: { name: hash } },
          key,
          signature,
          toBytes(data),
        ),
      ),
  },

  // ── RSA-PSS ─────────────────────────────────────────────────────────────

  rsaPss: {
    sign: (key: CryptoKeyDescriptor, data: string | Uint8Array, saltLength: number = 32) =>
      cryptoTask(async () => {
        const buffer = await getCrypto().subtle.sign(
          { name: "RSA-PSS", saltLength },
          key,
          toBytes(data),
        );
        return new Uint8Array(buffer);
      }),
    verify: (
      key: CryptoKeyDescriptor,
      signature: Uint8Array,
      data: string | Uint8Array,
      saltLength: number = 32,
    ) =>
      cryptoTask(() =>
        getCrypto().subtle.verify({ name: "RSA-PSS", saltLength }, key, signature, toBytes(data)),
      ),
  },

  // ── RSA-OAEP ────────────────────────────────────────────────────────────

  rsaOaep: {
    encrypt: (key: CryptoKeyDescriptor, data: string | Uint8Array) =>
      cryptoTask(async () => {
        const buffer = await getCrypto().subtle.encrypt({ name: "RSA-OAEP" }, key, toBytes(data));
        return new Uint8Array(buffer);
      }),
    decrypt: (key: CryptoKeyDescriptor, data: Uint8Array) =>
      cryptoTask(async () => {
        const buffer = await getCrypto().subtle.decrypt({ name: "RSA-OAEP" }, key, data);
        return new Uint8Array(buffer);
      }),
  },

  // ── Key derivation ──────────────────────────────────────────────────────

  pbkdf2: {
    deriveBits: (
      password: string | Uint8Array,
      salt: Uint8Array,
      iterations: number,
      hash: HashAlgorithm,
      bits: number,
    ) =>
      cryptoTask(async () => {
        const subtle = getCrypto().subtle;
        const baseKey = await subtle.importKey("raw", toBytes(password), "PBKDF2", false, [
          "deriveBits",
        ]);
        const buffer = await subtle.deriveBits(
          { name: "PBKDF2", salt, iterations, hash: { name: hash } },
          baseKey,
          bits,
        );
        return new Uint8Array(buffer);
      }),
  },

  hkdf: {
    deriveBits: (
      keyMaterial: Uint8Array,
      salt: Uint8Array,
      info: Uint8Array,
      hash: HashAlgorithm,
      bits: number,
    ) =>
      cryptoTask(async () => {
        const subtle = getCrypto().subtle;
        const baseKey = await subtle.importKey("raw", keyMaterial, "HKDF", false, ["deriveBits"]);
        const buffer = await subtle.deriveBits(
          { name: "HKDF", salt, info, hash: { name: hash } },
          baseKey,
          bits,
        );
        return new Uint8Array(buffer);
      }),
  },

  argon2: {
    deriveBits: (password: string | Uint8Array, salt: Uint8Array, options: Argon2Options) =>
      cryptoTask(() => deriveArgon2Bits(password, salt, options)),
  },

  // ── ECDH ────────────────────────────────────────────────────────────────

  ecdh: {
    deriveBits: (privateKey: CryptoKeyDescriptor, publicKey: CryptoKeyDescriptor, bits: number) =>
      cryptoTask(async () => {
        const buffer = await getCrypto().subtle.deriveBits(
          { name: "ECDH", public: publicKey },
          privateKey,
          bits,
        );
        return new Uint8Array(buffer);
      }),
  },

  // ── Key management ──────────────────────────────────────────────────────

  generateKey: {
    hmac: (hash: HashAlgorithm, options?: CryptoKeyOptions) =>
      cryptoTask(
        () =>
          getCrypto().subtle.generateKey(
            { name: "HMAC", hash: { name: hash } },
            options?.extractable ?? false,
            ["sign", "verify"],
          ) as Promise<CryptoKeyDescriptor>,
      ),
    aesGcm: (length: AesLength, options?: CryptoKeyOptions) =>
      cryptoTask(
        () =>
          getCrypto().subtle.generateKey(
            { name: "AES-GCM", length },
            options?.extractable ?? false,
            ["encrypt", "decrypt"],
          ) as Promise<CryptoKeyDescriptor>,
      ),
    aesCbc: (length: AesLength, options?: CryptoKeyOptions) =>
      cryptoTask(
        () =>
          getCrypto().subtle.generateKey(
            { name: "AES-CBC", length },
            options?.extractable ?? false,
            ["encrypt", "decrypt"],
          ) as Promise<CryptoKeyDescriptor>,
      ),
    ecdsa: (curve: NamedCurve, options?: CryptoKeyOptions) =>
      cryptoTask(
        () =>
          getCrypto().subtle.generateKey(
            { name: "ECDSA", namedCurve: curve },
            options?.extractable ?? false,
            ["sign", "verify"],
          ) as Promise<CryptoKeyPairDescriptor>,
      ),
    rsaPss: (modulusLength: number, hash: HashAlgorithm, options?: CryptoKeyOptions) =>
      cryptoTask(
        () =>
          getCrypto().subtle.generateKey(
            {
              name: "RSA-PSS",
              modulusLength,
              publicExponent: new Uint8Array([1, 0, 1]),
              hash: { name: hash },
            },
            options?.extractable ?? false,
            ["sign", "verify"],
          ) as Promise<CryptoKeyPairDescriptor>,
      ),
    rsaOaep: (modulusLength: number, hash: HashAlgorithm, options?: CryptoKeyOptions) =>
      cryptoTask(
        () =>
          getCrypto().subtle.generateKey(
            {
              name: "RSA-OAEP",
              modulusLength,
              publicExponent: new Uint8Array([1, 0, 1]),
              hash: { name: hash },
            },
            options?.extractable ?? false,
            ["encrypt", "decrypt"],
          ) as Promise<CryptoKeyPairDescriptor>,
      ),
    ecdh: (curve: NamedCurve, options?: CryptoKeyOptions) =>
      cryptoTask(
        () =>
          getCrypto().subtle.generateKey(
            { name: "ECDH", namedCurve: curve },
            options?.extractable ?? false,
            ["deriveBits"],
          ) as Promise<CryptoKeyPairDescriptor>,
      ),
  },

  importKey: {
    raw: (
      keyData: Uint8Array,
      algorithm: string | Record<string, unknown>,
      usages: readonly KeyUsage[],
      options?: CryptoKeyOptions,
    ) =>
      cryptoTask(() =>
        getCrypto().subtle.importKey(
          "raw",
          keyData,
          algorithm,
          options?.extractable ?? false,
          usages,
        ),
      ),
    jwk: (
      keyData: Record<string, unknown>,
      algorithm: string | Record<string, unknown>,
      usages: readonly KeyUsage[],
      options?: CryptoKeyOptions,
    ) =>
      cryptoTask(() =>
        getCrypto().subtle.importKey(
          "jwk",
          keyData,
          algorithm,
          options?.extractable ?? false,
          usages,
        ),
      ),
    pkcs8: (
      keyData: Uint8Array,
      algorithm: string | Record<string, unknown>,
      usages: readonly KeyUsage[],
      options?: CryptoKeyOptions,
    ) =>
      cryptoTask(() =>
        getCrypto().subtle.importKey(
          "pkcs8",
          keyData,
          algorithm,
          options?.extractable ?? false,
          usages,
        ),
      ),
    spki: (
      keyData: Uint8Array,
      algorithm: string | Record<string, unknown>,
      usages: readonly KeyUsage[],
      options?: CryptoKeyOptions,
    ) =>
      cryptoTask(() =>
        getCrypto().subtle.importKey(
          "spki",
          keyData,
          algorithm,
          options?.extractable ?? true,
          usages,
        ),
      ),
  },

  exportKey: (format: KeyFormat, key: CryptoKeyDescriptor) =>
    cryptoTask(async () => {
      const result = await getCrypto().subtle.exportKey(format, key);
      if (result instanceof ArrayBuffer)
        return new Uint8Array(result) as Uint8Array | Record<string, unknown>;
      return result;
    }),

  wrapKey: (
    format: KeyFormat,
    key: CryptoKeyDescriptor,
    wrappingKey: CryptoKeyDescriptor,
    wrapAlgorithm: Record<string, unknown>,
  ) =>
    cryptoTask(async () => {
      const buffer = await getCrypto().subtle.wrapKey(format, key, wrappingKey, wrapAlgorithm);
      return new Uint8Array(buffer);
    }),

  unwrapKey: (
    format: KeyFormat,
    wrappedKey: Uint8Array,
    unwrappingKey: CryptoKeyDescriptor,
    unwrapAlgorithm: Record<string, unknown>,
    unwrappedKeyAlgorithm: string | Record<string, unknown>,
    extractable: boolean,
    keyUsages: readonly KeyUsage[],
  ) =>
    cryptoTask(() =>
      getCrypto().subtle.unwrapKey(
        format,
        wrappedKey,
        unwrappingKey,
        unwrapAlgorithm,
        unwrappedKeyAlgorithm,
        extractable,
        keyUsages,
      ),
    ),
};
