import { roundBinary, roundDecimalToFloat } from '../interpreter/binaryFloat';
import { compileError } from './errors';
import type { Syntax } from './syntax';
import { type CharacterTypeName, type FloatType, intMax, type IntName, type IntType, sizeOf, UCHAR } from './types';

/** The value and type of an integer or floating-point literal, as clang++ reads it. */
export function numberLiteral(node: Syntax): { type: IntType | FloatType; value: number | bigint } {
  const text = node.text.replaceAll("'", '');
  const lower = text.toLowerCase();
  const isHex = lower.startsWith('0x');
  const isFloat = isHex ? lower.includes('p') : /[.e]/.test(lower) && !lower.startsWith('0b');
  if (isFloat) return floatLiteral(node, lower, isHex);
  const match = /^(0x[\da-f]+|0b[01]+|0[0-7]*|[1-9]\d*)([ul]*|z|uz|zu)$/.exec(lower);
  if (!match) return compileError(node.row, `${node.text} は数として読めません。`);
  const [, digits, suffix] = match;
  const value = parseInteger(digits);
  const isDecimal = !(digits.startsWith('0') && digits.length > 1);
  const type = integerLiteralType(value, suffix, isDecimal);
  if (!type) return compileError(node.row, `整数リテラル ${node.text} が大きすぎます。`);
  const wide = type === 'long' || type === 'ulong' || type === 'llong' || type === 'ullong';
  return { type: { kind: 'int', name: type }, value: wide ? value : Number(value) };
}

function parseInteger(digits: string): bigint {
  if (digits.startsWith('0b')) return BigInt(digits);
  if (digits.startsWith('0x')) return BigInt(digits);
  if (digits.length > 1 && digits.startsWith('0')) return BigInt(`0o${digits.slice(1)}`);
  return BigInt(digits);
}

/** The first type of the literal's list (C++20 [lex.icon]) that holds its value. */
function integerLiteralType(value: bigint, suffix: string, isDecimal: boolean): IntName | undefined {
  const isUnsigned = suffix.includes('u');
  const longs = suffix.replaceAll('u', '').length;
  if (suffix.includes('z')) return isUnsigned ? 'ulong' : 'long';
  let candidates: IntName[];
  if (isUnsigned)
    candidates = longs === 2 ? ['ullong'] : longs === 1 ? ['ulong', 'ullong'] : ['uint', 'ulong', 'ullong'];
  else if (isDecimal) candidates = longs === 2 ? ['llong'] : longs === 1 ? ['long', 'llong'] : ['int', 'long', 'llong'];
  else {
    candidates =
      longs === 2
        ? ['llong', 'ullong']
        : longs === 1
          ? ['long', 'ulong', 'llong', 'ullong']
          : ['int', 'uint', 'long', 'ulong', 'llong', 'ullong'];
  }
  const found = candidates.find((name) => value <= intMax(name));
  // clang++ reads a decimal literal too large for every signed type as unsigned long long, with a warning.
  if (!found && isDecimal && !isUnsigned && value <= intMax('ullong')) return 'ullong';
  return found;
}

function floatLiteral(node: Syntax, lower: string, isHex: boolean): { type: FloatType; value: number } {
  let body = lower;
  let name: FloatType['name'] = 'double';
  if (!isHex || /p[+-]?\d+[fl]$/.test(lower)) {
    if (body.endsWith('f')) {
      name = 'float';
      body = body.slice(0, -1);
    } else if (body.endsWith('l')) {
      name = 'ldouble';
      body = body.slice(0, -1);
    }
  }
  const value = isHex ? hexFloat(body, name === 'float') : name === 'float' ? decimalFloat(body) : Number(body);
  if (Number.isNaN(value)) return compileError(node.row, `${node.text} は数として読めません。`);
  return { type: { kind: 'float', name }, value };
}

function hexFloat(text: string, isFloat: boolean): number {
  const match = /^0x([\da-f]*)\.?([\da-f]*)p([+-]?\d+)$/.exec(text);
  if (!match) return Number.NaN;
  const [, whole, fraction, exponent] = match;
  const digits = whole + fraction;
  if (!digits) return Number.NaN;
  return roundBinary(BigInt(`0x${digits}`), 1n, Number(exponent) - 4 * fraction.length, isFloat);
}

function decimalFloat(text: string): number {
  const match = /^(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/.exec(text);
  if (!match || !(match[1] || match[2])) return Number.NaN;
  return roundDecimalToFloat(match[1], match[2] ?? '', Number(match[3] ?? 0));
}

/** The bytes a character or string literal's content stands for, in UTF-8, with its escapes resolved. */
export function literalBytes(parts: readonly Syntax[]): string {
  let bytes = '';
  for (const part of parts) {
    if (!part.isNamed) continue;
    bytes += part.type.endsWith('escape_sequence') ? escapeBytes(part) : utf8(part.text);
  }
  return bytes;
}

/** Encodes text as UTF-8, as a string of character codes below 256. */
export function utf8(text: string): string {
  // oxlint-disable-next-line no-control-regex -- ASCII text encodes to itself.
  if (/^[\u0000-\u007F]*$/.test(text)) return text;
  return String.fromCodePoint(...new TextEncoder().encode(text));
}

const SIMPLE_ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '\r',
  a: '\u0007',
  b: '\b',
  f: '\f',
  v: '\v',
  '\\': '\\',
  "'": "'",
  '"': '"',
  '?': '?',
};

function escapeBytes(part: Syntax): string {
  const numeric = numericEscape(part, UCHAR);
  if (numeric !== undefined) return String.fromCodePoint(numeric);
  const body = part.text.slice(1);
  if (body in SIMPLE_ESCAPES) return SIMPLE_ESCAPES[body];
  // A backslash at the end of a line splices the lines (C++20 [lex.phases]), which the grammar reads as an escape.
  if (/^\r?\n$/.test(body)) return '';
  if (/^[uU]/.test(body)) {
    const point = /^u[\da-fA-F]{4}$|^U[\da-fA-F]{8}$/.test(body) ? Number.parseInt(body.slice(1), 16) : Number.NaN;
    if (!Number.isInteger(point) || point > 0x10_ff_ff || (point >= 0xd8_00 && point <= 0xdf_ff))
      return compileError(part.row, `${part.text} は有効な Unicode エスケープではありません。`);
    return utf8(String.fromCodePoint(point));
  }
  // clang++ warns of an unknown escape and keeps the character.
  return utf8(body);
}

/** The code unit an octal or hexadecimal escape stands for, which fits the unit's width, or undefined for another escape. */
function numericEscape(part: Syntax, unit: IntType): number | undefined {
  const body = part.text.slice(1);
  const isOctal = /^[0-7]{1,3}$/.test(body);
  if (!isOctal && !/^x[\da-fA-F]+$/.test(body)) return undefined;
  const value = BigInt(isOctal ? `0o${body}` : `0${body}`);
  const modulus = 1n << BigInt(8 * sizeOf(unit));
  if (value >= modulus) return compileError(part.row, `${part.text} は、文字の値の範囲を超えています。`);
  return Number(value > intMax(unit.name) ? value - modulus : value);
}

export type LiteralPrefix = 'u8' | 'u' | 'U' | 'L';

/** The character type of the literals with each prefix, as arm64 macOS represents it. */
export const LITERAL_TYPES: Readonly<Record<LiteralPrefix, IntType & { character: CharacterTypeName }>> = {
  u8: { kind: 'int', name: 'uchar', character: 'char8_t' },
  u: { kind: 'int', name: 'ushort', character: 'char16_t' },
  U: { kind: 'int', name: 'uint', character: 'char32_t' },
  L: { kind: 'int', name: 'int', character: 'wchar_t' },
};

/** The prefix of a wide or Unicode character or string literal, if it has one. */
export function literalPrefix(node: Syntax): LiteralPrefix | undefined {
  return /^(u8|u|U|L)(?=R?['"])/.exec(node.text)?.[1] as LiteralPrefix | undefined;
}

/**
 * The code units a prefixed literal's content stands for, in its character type, with its escapes resolved: an octal
 * or hexadecimal escape is one code unit of its value, as no encoding applies to it.
 */
export function literalCodeUnits(parts: readonly Syntax[], prefix: LiteralPrefix): number[] {
  return parts.flatMap((part) => {
    if (!part.isNamed) return [];
    const numeric = part.type.endsWith('escape_sequence') ? numericEscape(part, LITERAL_TYPES[prefix]) : undefined;
    return numeric === undefined ? codeUnits(literalBytes([part]), prefix) : [numeric];
  });
}

/**
 * The code units of text in UTF-8 bytes, in the encoding of a prefix's character type: UTF-8 for `u8`, UTF-16 for
 * `u`, and UTF-32 for `U` and `L` (whose `wchar_t` arm64 macOS makes 32-bit).
 */
export function codeUnits(bytes: string, prefix: LiteralPrefix): number[] {
  if (prefix === 'u8') return [...bytes].map((byte) => byte.codePointAt(0) as number);
  const text = new TextDecoder().decode(Uint8Array.from([...bytes].map((byte) => byte.codePointAt(0) as number)));
  // oxlint-disable-next-line unicorn/prefer-code-point -- A char16_t literal holds UTF-16 code units, surrogates included.
  if (prefix === 'u') return Array.from({ length: text.length }, (_, index) => text.charCodeAt(index));
  return [...text].map((char) => char.codePointAt(0) as number);
}
