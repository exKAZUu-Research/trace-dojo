import type { Span } from './ast';
import { floatBits, floatFromBits } from './floatBits';
import { normalize } from './infer';
import { fieldTypes } from './interpreter';
import { layoutOf, reprCLayout, tupleLayout } from './natives/layout';
import { MOVED, type Runtime, RustPanic, SLOT_BYTES, UnsupportedAtRun } from './runtime';
import { intBits, shallow, type Type } from './types';
import { StructValue, type Value } from './values';

interface UnionAccess {
  runtime: Runtime;
  span: Span;
}

interface Storage {
  bytes: Uint8Array;
  runtime: Runtime;
}

export function readUnionField(
  owner: StructValue,
  types: Type[],
  index: number,
  { runtime, span }: UnionAccess
): Value {
  if (owner.fields[index] !== MOVED) return owner.fields[index];
  const written = owner.fields.findIndex((field) => field !== MOVED);
  if (written === -1) throw new RustPanic('共用体のフィールドに値がありません。', span);
  const width = unionFieldWidth(types[index], runtime, span);
  const previousWidth = unionFieldWidth(types[written], runtime, span);
  const bytes = initializedBytes(owner, types, written, previousWidth, runtime);
  if (bytes && width <= bytes.length) {
    const value = readBytes({ bytes, runtime }, 0, types[index]);
    if (value !== undefined) return value;
  }
  throw new UnsupportedAtRun('共用体の別のフィールドとして読むことは、この採点環境では使えません。', span);
}

export function setUnionField(
  owner: StructValue,
  types: Type[],
  index: number,
  value: Value,
  { runtime, span }: UnionAccess
): void {
  if (owner.fields[index] === MOVED) {
    const written = owner.fields.findIndex((field) => field !== MOVED);
    owner.unionStorage = written === -1 ? undefined : preservedBytes(owner, types, written, index, { runtime, span });
    owner.fields.fill(MOVED);
  }
  owner.fields[index] = value;
}

function preservedBytes(
  owner: StructValue,
  types: Type[],
  written: number,
  next: number,
  { runtime, span }: UnionAccess
): Uint8Array | undefined {
  try {
    const width = unionFieldWidth(types[next], runtime, span);
    const previousWidth = unionFieldWidth(types[written], runtime, span);
    if (width < Math.max(previousWidth, owner.unionStorage?.length ?? 0)) {
      return initializedBytes(owner, types, written, previousWidth, runtime);
    }
  } catch (error) {
    if (!(error instanceof UnsupportedAtRun)) throw error;
  }
  return undefined;
}

function unionFieldWidth(type: Type, runtime: Runtime, span: Span): number {
  return layoutOf(type, (def) => {
    runtime.spend();
    if (def?.hasExplicitEnumTag)
      throw new UnsupportedAtRun(
        '#[repr] で配置を変えた型を含む共用体の読み替えは、この採点環境では使えません。',
        span
      );
  }).size;
}

/** The active field may have changed through a nested mutable place since its wider field was saved. */
function initializedBytes(
  owner: StructValue,
  types: Type[],
  written: number,
  previousWidth: number,
  runtime: Runtime
): Uint8Array | undefined {
  const size = owner.unionStorage?.length ?? previousWidth;
  runtime.allocate(Math.ceil(size / SLOT_BYTES), size);
  const bytes = owner.unionStorage ? new Uint8Array(owner.unionStorage) : new Uint8Array(size);
  return writeBytes({ bytes, runtime }, 0, owner.fields[written], types[written]) ? bytes : undefined;
}

function writeBytes(storage: Storage, offset: number, value: Value, type: Type): boolean {
  if (value === MOVED) return false;
  const scalar = scalarBits(value, type);
  if (scalar) {
    for (let byte = 0; byte < scalar.width / 8; byte++) {
      storage.bytes[offset + byte] = Number((scalar.bits >> BigInt(8 * byte)) & 0xffn);
    }
    return true;
  }
  const parts = partsOf(type, storage.runtime);
  if (!parts) return false;
  const values = Array.isArray(value) ? value : (value as StructValue).fields;
  return parts.every((part, index) => writeBytes(storage, offset + part.offset, values[index], part.type));
}

function readBytes(storage: Storage, offset: number, type: Type): Value | undefined {
  const t = normalize(shallow(type));
  const scalar = scalarWidth(t);
  if (scalar !== undefined) {
    let bits = 0n;
    for (let byte = scalar / 8 - 1; byte >= 0; byte--) bits = (bits << 8n) | BigInt(storage.bytes[offset + byte]);
    return scalarOfBits(bits, t);
  }
  const parts = partsOf(t, storage.runtime);
  if (!parts) return undefined;
  const values: Value[] = [];
  for (const part of parts) {
    const value = readBytes(storage, offset + part.offset, part.type);
    if (value === undefined) return undefined;
    values.push(value);
  }
  return t.kind === 'adt' ? new StructValue(t.def, values) : values;
}

function scalarBits(value: Value, type: Type): { bits: bigint; width: number } | undefined {
  const t = normalize(shallow(type));
  const width = scalarWidth(t);
  if (width === undefined) return undefined;
  if (t.kind === 'int') return { bits: BigInt.asUintN(width, value as bigint), width };
  if (t.kind === 'float') return { bits: floatBits(value, width as 32 | 64), width };
  if (t.kind === 'bool') return { bits: value ? 1n : 0n, width };
  return { bits: BigInt((value as string).codePointAt(0) ?? 0), width };
}

function scalarWidth(t: Type): number | undefined {
  if (t.kind === 'int') return intBits(t.name);
  if (t.kind === 'float') return t.name === 'f32' ? 32 : 64;
  if (t.kind === 'bool') return 8;
  if (t.kind === 'char') return 32;
  return undefined;
}

/** A scalar of `bits`, or undefined for the bits no `bool` or `char` has. */
function scalarOfBits(bits: bigint, t: Type): Value | undefined {
  if (t.kind === 'int') return t.name.startsWith('i') ? BigInt.asIntN(intBits(t.name), bits) : bits;
  if (t.kind === 'float') return floatFromBits(bits, t.name === 'f32' ? 32 : 64);
  if (t.kind === 'bool') return bits <= 1n ? bits === 1n : undefined;
  const isScalarValue = bits < 0x11_00_00n && (bits < 0xd8_00n || bits > 0xdf_ffn);
  return isScalarValue ? String.fromCodePoint(Number(bits)) : undefined;
}

/** The parts of an array, a tuple or a struct, at their offsets. */
function partsOf(type: Type, runtime: Runtime): { type: Type; offset: number }[] | undefined {
  const t = normalize(shallow(type));
  if (t.kind === 'array') {
    runtime.allocate(t.len);
    runtime.spend(t.len);
    const size = layoutOf(t.elem).size;
    return Array.from({ length: t.len }, (_, index) => ({ type: t.elem, offset: index * size }));
  }
  if (t.kind === 'tuple') {
    const { offsets } = tupleLayout(t.elems.map((elem) => layoutOf(elem)));
    return t.elems.map((elem, index) => ({ type: elem, offset: offsets[index] }));
  }
  if (t.kind === 'adt' && t.def.kind === 'struct' && !t.def.builtin && !t.def.isUnion) {
    const fields = fieldTypes(t.def, t.args, 0);
    if (!t.def.isReprC) return structParts(fields);
    const { offsets } = reprCLayout(fields.map((field) => layoutOf(field)));
    return fields.map((field, index) => ({ type: field, offset: offsets[index] }));
  }
  return undefined;
}

function structParts(types: Type[]): { type: Type; offset: number }[] {
  const layouts = types.map((type) => layoutOf(type));
  const offsets: number[] = [];
  let offset = 0;
  for (const index of [...types.keys()].toSorted((a, b) => layouts[b].align - layouts[a].align)) {
    offsets[index] = offset;
    offset += layouts[index].size;
  }
  return types.map((type, index) => ({ type, offset: offsets[index] }));
}
