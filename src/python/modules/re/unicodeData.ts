import { simpleLowerCode, simpleUpperCode } from '../../unicodeCase';
import { isAlnumCode, isDecimalCode, isSpaceCode } from '../../unicodeClasses';

export {
  isDecimalCode as unicodeIsDecimal,
  isSpaceCode as unicodeIsSpace,
  simpleLowerCode as unicodeLower,
  simpleUpperCode as unicodeUpper,
};

/**
 * `_sre.unicode_iscased`: whether simple case mapping changes `code`, which differs from `isCasedCode` (Unicode's
 * `Cased` property, e.g. `ª`, `º`, `ĸ`).
 */
export function unicodeIsCased(code: number): boolean {
  if (code < 0x80) return asciiIsCased(code);
  return simpleLowerCode(code) !== code || simpleUpperCode(code) !== code;
}

export function unicodeIsWord(code: number): boolean {
  if (code < 0x80) return isAsciiWord(code);
  return isAlnumCode(code);
}

export function isAsciiWord(code: number): boolean {
  return (
    code === 0x5f || (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
  );
}

export function isAsciiSpace(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d);
}

export function asciiLower(code: number): number {
  return code >= 0x41 && code <= 0x5a ? code + 0x20 : code;
}

export function asciiIsCased(code: number): boolean {
  return code >= 0 && code < 0x80 && (code | 0x20) >= 0x61 && (code | 0x20) <= 0x7a;
}
