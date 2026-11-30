import { floatBits, floatFromBits } from './floatBits';
import { normalize } from './infer';
import { fieldTypes } from './interpreter';
import { layoutOf, reprCLayout, tupleLayout } from './natives/layout';
import { MOVED } from './runtime';
import { intBits, shallow, type Type } from './types';
import { StructValue, type Value } from './values';

/**
 * The bytes a union's field holds, of plain data (numbers, `bool`, `char`, and arrays, tuples and structs of them) laid
 * out as `layoutOf` orders fields, little-endian; undefined for other types, whose bytes this environment does not have.
 */
export function bytesOf(value: Value, type: Type): Uint8Array | undefined {
  const bytes = new Uint8Array(layoutOf(type).size);
  return writeBytes(bytes, 0, value, type) ? bytes : undefined;
}

/** The value of `type` that the start of `bytes` holds, or undefined where they are too few or not a valid value. */
export function valueOfBytes(bytes: Uint8Array, type: Type): Value | undefined {
  if (layoutOf(type).size > bytes.length) return undefined;
  return readBytes(bytes, 0, type);
}

function writeBytes(bytes: Uint8Array, offset: number, value: Value, type: Type): boolean {
  if (value === MOVED) return false;
  const scalar = scalarBits(value, type);
  if (scalar) {
    for (let byte = 0; byte < scalar.width / 8; byte++) {
      bytes[offset + byte] = Number((scalar.bits >> BigInt(8 * byte)) & 0xffn);
    }
    return true;
  }
  const parts = partsOf(type);
  if (!parts) return false;
  const values = Array.isArray(value) ? value : (value as StructValue).fields;
  return parts.every((part, index) => writeBytes(bytes, offset + part.offset, values[index], part.type));
}

function readBytes(bytes: Uint8Array, offset: number, type: Type): Value | undefined {
  const t = normalize(shallow(type));
  const scalar = scalarWidth(t);
  if (scalar !== undefined) {
    let bits = 0n;
    for (let byte = scalar / 8 - 1; byte >= 0; byte--) bits = (bits << 8n) | BigInt(bytes[offset + byte]);
    return scalarOfBits(bits, t);
  }
  const parts = partsOf(t);
  if (!parts) return undefined;
  const values: Value[] = [];
  for (const part of parts) {
    const value = readBytes(bytes, offset + part.offset, part.type);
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
function partsOf(type: Type): { type: Type; offset: number }[] | undefined {
  const t = normalize(shallow(type));
  if (t.kind === 'array') {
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
