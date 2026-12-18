// Copyright 2026 igorjs. SPDX-License-Identifier: Apache-2.0

const UUID_EPOCH_OFFSET = 122_192_928_000_000_000n;
const MAX_UUID_TIMESTAMP = (1n << 60n) - 1n;
const MAX_NODE_ID = (1n << 48n) - 1n;
const MAX_CLOCK_SEQUENCE = (1 << 14) - 1;
const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

interface CryptoApi {
  getRandomValues<T extends Uint8Array>(array: T): T;
  randomUUID?(): string;
  readonly subtle: { digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer> };
}

export interface UUIDTimeOptions {
  /** Unix timestamp in milliseconds. Defaults to the current time. */
  readonly timestamp?: number;
  /** Optional 48-bit node identifier. Defaults to a random multicast node ID. */
  readonly nodeId?: bigint;
  /** Optional clock sequence from 0 through 16,383. */
  readonly clockSequence?: number;
}

export interface UUIDv2Options extends UUIDTimeOptions {
  /** DCE local identifier encoded in the time-low field. */
  readonly localId: number;
  /** DCE domain: 0 for person, 1 for group, 2 for organization. */
  readonly domain: 0 | 1 | 2;
  /** Optional six-bit clock sequence from 0 through 63. */
  readonly clockSequence?: number;
}

export interface UUIDv8Options {
  /** RFC 9562 custom_a field, an unsigned 48-bit integer. */
  readonly customA?: bigint;
  /** RFC 9562 custom_b field, an unsigned 12-bit integer. */
  readonly customB?: number;
  /** RFC 9562 custom_c field, an unsigned 62-bit integer. */
  readonly customC?: bigint;
}

let lastTimestamp = 0n;
let randomNodeId: bigint | undefined;
let randomClockSequence: number | undefined;

const cryptoApi = (): CryptoApi => {
  const api = (globalThis as unknown as { crypto?: CryptoApi }).crypto;
  if (api?.getRandomValues === undefined)
    throw new Error("Web Crypto random generation is unavailable in this runtime");
  return api;
};

const randomBytes = (size: number): Uint8Array => cryptoApi().getRandomValues(new Uint8Array(size));

const randomNode = (): bigint => {
  randomNodeId ??= BigInt(`0x${bytesHex(randomBytes(6))}`) | (1n << 40n);
  return randomNodeId;
};

const randomSequence = (): number => {
  const bytes = randomBytes(2);
  randomClockSequence ??= ((bytes[0]! << 8) | bytes[1]!) & MAX_CLOCK_SEQUENCE;
  return randomClockSequence;
};

const bytesHex = (bytes: Uint8Array): string =>
  Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

const toUuid = (bytes: Uint8Array): string => {
  const hex = bytesHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const fromUuid = (value: string): Uint8Array => {
  if (!UUID_TEXT.test(value)) throw new TypeError("Namespace must be a UUID string");
  const hex = value.replaceAll("-", "");
  return Uint8Array.from({ length: 16 }, (_, index) =>
    Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16),
  );
};

const setVariant = (bytes: Uint8Array): void => {
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
};

const checkClockSequence = (sequence: number | undefined): number => {
  const value = sequence ?? randomSequence();
  if (!Number.isInteger(value) || value < 0 || value > MAX_CLOCK_SEQUENCE) {
    throw new RangeError("clockSequence must be an integer from 0 through 16383");
  }
  return value;
};

const checkNodeId = (nodeId: bigint | undefined): bigint => {
  const value = nodeId ?? randomNode();
  if (value < 0n || value > MAX_NODE_ID)
    throw new RangeError("nodeId must be an unsigned 48-bit integer");
  return value;
};

const uuidTimestamp = (timestamp?: number): bigint => {
  const unixMilliseconds = timestamp ?? Date.now();
  if (!Number.isSafeInteger(unixMilliseconds) || unixMilliseconds < 0) {
    throw new RangeError("timestamp must be a non-negative safe integer in milliseconds");
  }
  const current = UUID_EPOCH_OFFSET + BigInt(unixMilliseconds) * 10_000n;
  if (timestamp !== undefined) {
    if (current > MAX_UUID_TIMESTAMP) throw new RangeError("timestamp exceeds the UUID time range");
    return current;
  }
  lastTimestamp = current > lastTimestamp ? current : lastTimestamp + 1n;
  if (lastTimestamp > MAX_UUID_TIMESTAMP)
    throw new RangeError("timestamp exceeds the UUID time range");
  return lastTimestamp;
};

const setNodeAndSequence = (bytes: Uint8Array, nodeId: bigint, clockSequence: number): void => {
  bytes[8] = ((clockSequence >>> 8) & 0x3f) | 0x80;
  bytes[9] = clockSequence & 0xff;
  for (let index = 0; index < 6; index++) {
    bytes[10 + index] = Number((nodeId >> BigInt((5 - index) * 8)) & 0xffn);
  }
};

const timeUuid = (version: 1 | 6, options: UUIDTimeOptions = {}): string => {
  const timestamp = uuidTimestamp(options.timestamp);
  const bytes = new Uint8Array(16);
  if (version === 1) {
    const low = Number(timestamp & 0xffff_ffffn);
    const mid = Number((timestamp >> 32n) & 0xffffn);
    const high = Number((timestamp >> 48n) & 0x0fffn) | 0x1000;
    bytes[0] = low >>> 24;
    bytes[1] = low >>> 16;
    bytes[2] = low >>> 8;
    bytes[3] = low;
    bytes[4] = mid >>> 8;
    bytes[5] = mid;
    bytes[6] = high >>> 8;
    bytes[7] = high;
  } else {
    const high = Number((timestamp >> 28n) & 0xffff_ffffn);
    const mid = Number((timestamp >> 12n) & 0xffffn);
    const low = Number(timestamp & 0x0fffn) | 0x6000;
    bytes[0] = high >>> 24;
    bytes[1] = high >>> 16;
    bytes[2] = high >>> 8;
    bytes[3] = high;
    bytes[4] = mid >>> 8;
    bytes[5] = mid;
    bytes[6] = low >>> 8;
    bytes[7] = low;
  }
  setNodeAndSequence(bytes, checkNodeId(options.nodeId), checkClockSequence(options.clockSequence));
  return toUuid(bytes);
};

export const generateUUIDv1 = (options?: UUIDTimeOptions): string => timeUuid(1, options);
export const generateUUIDv6 = (options?: UUIDTimeOptions): string => timeUuid(6, options);

export const generateUUIDv2 = (options: UUIDv2Options): string => {
  if (!Number.isInteger(options.localId) || options.localId < 0 || options.localId > 0xffff_ffff) {
    throw new RangeError("localId must be an unsigned 32-bit integer");
  }
  if (options.domain !== 0 && options.domain !== 1 && options.domain !== 2) {
    throw new RangeError("domain must be 0 (person), 1 (group), or 2 (organization)");
  }
  const timestamp = uuidTimestamp(options.timestamp);
  const bytes = new Uint8Array(16);
  const mid = Number((timestamp >> 32n) & 0xffffn);
  const high = Number((timestamp >> 48n) & 0x0fffn) | 0x2000;
  bytes[0] = options.localId >>> 24;
  bytes[1] = options.localId >>> 16;
  bytes[2] = options.localId >>> 8;
  bytes[3] = options.localId;
  bytes[4] = mid >>> 8;
  bytes[5] = mid;
  bytes[6] = high >>> 8;
  bytes[7] = high;
  const sequence = options.clockSequence ?? randomSequence() & 0x3f;
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 63) {
    throw new RangeError("UUIDv2 clockSequence must be an integer from 0 through 63");
  }
  bytes[8] = sequence | 0x80;
  bytes[9] = options.domain;
  const nodeId = checkNodeId(options.nodeId);
  for (let index = 0; index < 6; index++) {
    bytes[10 + index] = Number((nodeId >> BigInt((5 - index) * 8)) & 0xffn);
  }
  return toUuid(bytes);
};

export const generateUUIDv4 = (): string => {
  const api = cryptoApi();
  if (api.randomUUID !== undefined) return api.randomUUID();
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  setVariant(bytes);
  return toUuid(bytes);
};

const namespaceNameBytes = (namespace: string, name: string): Uint8Array => {
  const namespaceBytes = fromUuid(namespace);
  const nameBytes = encoder.encode(name);
  const result = new Uint8Array(namespaceBytes.length + nameBytes.length);
  result.set(namespaceBytes);
  result.set(nameBytes, namespaceBytes.length);
  return result;
};

const md5Step = (
  a: number,
  b: number,
  c: number,
  d: number,
  words: Uint32Array,
  index: number,
  constants: readonly number[],
  shifts: readonly number[],
): readonly [number, number, number, number] => {
  let f: number;
  let wordIndex: number;
  let round: number;
  if (index < 16) {
    f = (b & c) | (~b & d);
    wordIndex = index;
    round = 0;
  } else if (index < 32) {
    f = (d & b) | (~d & c);
    wordIndex = (5 * index + 1) % 16;
    round = 1;
  } else if (index < 48) {
    f = b ^ c ^ d;
    wordIndex = (3 * index + 5) % 16;
    round = 2;
  } else {
    f = c ^ (b | ~d);
    wordIndex = (7 * index) % 16;
    round = 3;
  }
  const shift = shifts[round * 4 + (index % 4)]!;
  const sum = (a + f + constants[index]! + words[wordIndex]!) >>> 0;
  const rotated = ((sum << shift) | (sum >>> (32 - shift))) >>> 0;
  return [d, c, b, (b + rotated) >>> 0];
};

const md5 = (input: Uint8Array): Uint8Array => {
  const paddedLength = Math.ceil((input.length + 9) / 64) * 64;
  const message = new Uint8Array(paddedLength);
  message.set(input);
  message[input.length] = 0x80;
  let bitLength = BigInt(input.length) * 8n;
  for (let index = 0; index < 8; index++) {
    message[paddedLength - 8 + index] = Number(bitLength & 0xffn);
    bitLength >>= 8n;
  }
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const constants = Array.from({ length: 64 }, (_, index) =>
    Math.floor(Math.abs(Math.sin(index + 1)) * 0x1_0000_0000),
  );
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const words = new Uint32Array(16);
  for (let offset = 0; offset < message.length; offset += 64) {
    for (let index = 0; index < 16; index++) {
      const position = offset + index * 4;
      words[index] =
        message[position]! |
        (message[position + 1]! << 8) |
        (message[position + 2]! << 16) |
        (message[position + 3]! << 24);
    }
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let index = 0; index < 64; index++) {
      [a, d, c, b] = md5Step(a, b, c, d, words, index, constants, shifts);
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const digest = new Uint8Array(16);
  [a0, b0, c0, d0].forEach((word, wordIndex) => {
    for (let index = 0; index < 4; index++) digest[wordIndex * 4 + index] = word >>> (index * 8);
  });
  return digest;
};

const formatNameUuid = (digest: Uint8Array, version: 3 | 5): string => {
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | (version << 4);
  setVariant(bytes);
  return toUuid(bytes);
};

export const generateUUIDv3 = (namespace: string, name: string): string =>
  formatNameUuid(md5(namespaceNameBytes(namespace, name)), 3);

export const generateUUIDv5 = async (namespace: string, name: string): Promise<string> => {
  const digest = await cryptoApi().subtle.digest("SHA-1", namespaceNameBytes(namespace, name));
  return formatNameUuid(new Uint8Array(digest), 5);
};

export const generateUUIDv7 = (timestamp = Date.now()): string => {
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > 0xffff_ffff_ffff) {
    throw new RangeError("timestamp must be an unsigned 48-bit Unix timestamp in milliseconds");
  }
  const bytes = randomBytes(16);
  let milliseconds = BigInt(timestamp);
  for (let index = 5; index >= 0; index--) {
    bytes[index] = Number(milliseconds & 0xffn);
    milliseconds >>= 8n;
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  setVariant(bytes);
  return toUuid(bytes);
};

const randomField = (length: number, max: bigint): bigint =>
  BigInt(`0x${bytesHex(randomBytes(length))}`) & max;

const checkedUUIDv8Field = (name: string, value: bigint, max: bigint): bigint => {
  if (value < 0n || value > max) throw new RangeError(`${name} is outside its UUIDv8 bit range`);
  return value;
};

export const generateUUIDv8 = (options: UUIDv8Options = {}): string => {
  const customAMax = (1n << 48n) - 1n;
  const customCMax = (1n << 62n) - 1n;
  const customA = checkedUUIDv8Field(
    "customA",
    options.customA ?? randomField(6, customAMax),
    customAMax,
  );
  const customB = checkedUUIDv8Field(
    "customB",
    BigInt(options.customB ?? randomField(2, 0xfffn)),
    0xfffn,
  );
  const customC = checkedUUIDv8Field(
    "customC",
    options.customC ?? randomField(8, customCMax),
    customCMax,
  );
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 6; index++) {
    bytes[index] = Number((customA >> BigInt((5 - index) * 8)) & 0xffn);
  }
  bytes[6] = 0x80 | Number((customB >> 8n) & 0x0fn);
  bytes[7] = Number(customB & 0xffn);
  bytes[8] = 0x80 | Number((customC >> 56n) & 0x3fn);
  for (let index = 9; index < 16; index++) {
    bytes[index] = Number((customC >> BigInt((15 - index) * 8)) & 0xffn);
  }
  return toUuid(bytes);
};
