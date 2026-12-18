// Copyright 2026 igorjs. SPDX-License-Identifier: Apache-2.0

import { Schema } from "../../data/schema.js";
import { TypeDef, type TypeDefClass } from "../type-def.js";

const UUIDBase: TypeDefClass<"UUID", string> = TypeDef("UUID", Schema.uuid);

/** A validated, nominal UUID string. Use `Crypto.uuidV4()` to generate UUID v4 values. */
export class UUID extends UUIDBase {}

/** The branded string value returned by `UUID.parse()`. */
export type UUIDValue = TypeDef.Infer<typeof UUID>;

const versionSchema = (version: number) =>
  Schema.string.refine(
    value =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) &&
      Number.parseInt(value[14]!, 16) === version,
    `UUID version ${version}`,
  );

const UUIDv1Base: TypeDefClass<"UUIDv1", string> = TypeDef("UUIDv1", versionSchema(1));
const UUIDv2Base: TypeDefClass<"UUIDv2", string> = TypeDef("UUIDv2", versionSchema(2));
const UUIDv3Base: TypeDefClass<"UUIDv3", string> = TypeDef("UUIDv3", versionSchema(3));
const UUIDv4Base: TypeDefClass<"UUIDv4", string> = TypeDef("UUIDv4", Schema.uuidV4);
const UUIDv5Base: TypeDefClass<"UUIDv5", string> = TypeDef("UUIDv5", versionSchema(5));
const UUIDv6Base: TypeDefClass<"UUIDv6", string> = TypeDef("UUIDv6", versionSchema(6));
const UUIDv7Base: TypeDefClass<"UUIDv7", string> = TypeDef("UUIDv7", versionSchema(7));
const UUIDv8Base: TypeDefClass<"UUIDv8", string> = TypeDef("UUIDv8", versionSchema(8));

/** TypeDef validators for RFC UUID versions 1 through 8. */
export class UUIDv1 extends UUIDv1Base {}
export class UUIDv2 extends UUIDv2Base {}
export class UUIDv3 extends UUIDv3Base {}
export class UUIDv4 extends UUIDv4Base {}
export class UUIDv5 extends UUIDv5Base {}
export class UUIDv6 extends UUIDv6Base {}
export class UUIDv7 extends UUIDv7Base {}
export class UUIDv8 extends UUIDv8Base {}

export type UUIDv4Value = TypeDef.Infer<typeof UUIDv4>;
