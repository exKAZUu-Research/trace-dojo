import { type Culture, type CultureInfoState, FormatInfoState } from '../cultures';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { CsObject, type Value } from '../values';
import { caseMapped, caseMappedText, type Casing, casingOf, charOfString, numericValueOf } from './nativesString';
import { fail, failNull, libraryType, unsupportedCall } from './support';

/**
 * TextInfo, a culture's casing and title casing, and the Unicode categories that `char.GetUnicodeCategory` and
 * `CharUnicodeInfo` give from the host's Unicode property escapes.
 */

const TEXT_INFO = 'System.Globalization.TextInfo';
const CHAR_UNICODE_INFO = 'System.Globalization.CharUnicodeInfo';

// ---- Unicode categories ----

/** The general categories in the order of .NET's `UnicodeCategory`, whose values are their indexes. */
const CATEGORIES = [
  'Lu',
  'Ll',
  'Lt',
  'Lm',
  'Lo',
  'Mn',
  'Mc',
  'Me',
  'Nd',
  'Nl',
  'No',
  'Zs',
  'Zl',
  'Zp',
  'Cc',
  'Cf',
  'Cs',
  'Co',
  'Pc',
  'Pd',
  'Ps',
  'Pe',
  'Pi',
  'Pf',
  'Po',
  'Sm',
  'Sc',
  'Sk',
  'So',
  'Cn',
].map((name) => new RegExp(String.raw`^\p{${name}}$`, 'u'));
const LOWERCASE_LETTER = 1;
const OTHER_LETTER = 4;
const DECIMAL_DIGIT_NUMBER = 8;
const OTHER_NOT_ASSIGNED = 29;
/** The categories that end a word for `ToTitleCase`: separators, controls, formats, punctuation, and symbols. */
const WORD_SEPARATORS = new Set([11, 12, 13, 14, 15, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28]);

function categoryOf(char: string): number {
  const index = CATEGORIES.findIndex((pattern) => pattern.test(char));
  return index === -1 ? OTHER_NOT_ASSIGNED : index;
}

/** The character at an index, a surrogate pair as one, and its category, as .NET reads a string's characters. */
function characterAt(text: string, index: number): { char: string; category: number } {
  const code = text.codePointAt(index) as number;
  const char = String.fromCodePoint(code);
  return { char, category: categoryOf(char) };
}

function isLetter(category: number): boolean {
  return category <= OTHER_LETTER;
}

// ---- Title case ----

/**
 * The title-case forms of the Latin digraphs (`ǆ` → `ǅ`), the letters whose title case differs from their upper
 * case; every other letter's title case is its upper case.
 */
const TITLE_CASE: ReadonlyMap<number, number> = new Map(
  [
    [0x1_c4, 0x1_c6, 0x1_c5],
    [0x1_c7, 0x1_c9, 0x1_c8],
    [0x1_ca, 0x1_cc, 0x1_cb],
    [0x1_f1, 0x1_f3, 0x1_f2],
  ].flatMap(([first, last, title]) => Array.from({ length: last - first + 1 }, (_, offset) => [first + offset, title]))
);

function titleCased(char: string, casing: Casing): string {
  if (char.length > 1) return char.toUpperCase();
  const code = char.codePointAt(0) as number;
  return String.fromCodePoint(TITLE_CASE.get(code) ?? caseMapped(code, true, casing));
}

/**
 * .NET's `TextInfo.ToTitleCase`: each word's first letter in title case and its other letters in lower case, but a
 * word without a lowercase letter, such as an acronym, as it is; an apostrophe starts a part that is lowercased, and
 * Dutch capitalizes a leading `ij` as `IJ`.
 */
function toTitleCase(text: string, casing: Casing, isDutch: boolean): string {
  let result = '';
  let index = 0;
  while (index < text.length) {
    const first = characterAt(text, index);
    if (!isLetter(first.category)) {
      result += first.char;
      index += first.char.length;
      continue;
    }
    const isIj = isDutch && /^[iI][jJ]/.test(text.slice(index, index + 2));
    result += isIj ? 'IJ' : titleCased(first.char, casing);
    index += isIj ? 2 : first.char.length;
    const rest = restOfWord(text, index, first.category === LOWERCASE_LETTER, casing);
    result += rest.text;
    index = rest.end;
  }
  return result;
}

/**
 * The rest of a word after its first letter, up to a word separator: lowercased unless it has no lowercase letter,
 * each part after an apostrophe on its own, as .NET's `ToTitleCase` reads it.
 */
function restOfWord(text: string, start: number, startsLower: boolean, casing: Casing): { text: string; end: number } {
  const lower = (part: string, hasLowerCase: boolean): string =>
    hasLowerCase ? caseMappedText(part, false, casing) : part;
  let result = '';
  let partStart = start;
  let hasLowerCase = startsLower;
  let index = start;
  while (index < text.length) {
    const next = characterAt(text, index);
    if (next.char === "'") {
      index++;
      result += lower(text.slice(partStart, index), hasLowerCase);
      partStart = index;
      hasLowerCase = true;
    } else if (isLetter(next.category) || !WORD_SEPARATORS.has(next.category)) {
      if (next.category === LOWERCASE_LETTER) hasLowerCase = true;
      index += next.char.length;
    } else {
      break;
    }
  }
  return { text: result + lower(text.slice(partStart, index), hasLowerCase), end: index };
}

// ---- TextInfo ----

/** The scripts written from right to left, whose cultures' `IsRightToLeft` is true; `Aran` is Urdu's Nastaliq Arabic. */
const RIGHT_TO_LEFT_SCRIPTS = new Set(['Adlm', 'Arab', 'Aran', 'Hebr', 'Mand', 'Nkoo', 'Rohg', 'Samr', 'Syrc', 'Thaa']);

function isRightToLeft(culture: Culture): boolean {
  if (culture.isInvariant) return false;
  return RIGHT_TO_LEFT_SCRIPTS.has(new Intl.Locale(culture.name).maximize().script ?? '');
}

/** The state of a TextInfo: its culture, whether it is read-only, and a list separator the program set. */
class TextInfoState extends FormatInfoState {
  listSeparator: string | undefined;
}

function textInfoOf(call: NativeCall, cultureInfo: Value): CsObject {
  const state = (cultureInfo as CsObject).native as CultureInfoState;
  if (!state.formats.text) {
    const object = new CsObject(libraryType(call, TEXT_INFO), []);
    object.native = new TextInfoState(state.culture, state.isReadOnly, 'text');
    state.formats.text = object;
  }
  return state.formats.text;
}

function stateOf(receiver: Value): TextInfoState {
  return (receiver as CsObject).native as TextInfoState;
}

function casingOfReceiver(receiver: Value): Casing {
  return casingOf(stateOf(receiver).culture);
}

const casingNative =
  (upper: boolean): NativeMethod =>
  (_call, receiver, [value]) => {
    if (typeof value === 'number') return caseMapped(value, upper, casingOfReceiver(receiver));
    if (value === undefined) failNull('str');
    return caseMappedText(value as string, upper, casingOfReceiver(receiver));
  };

defineNatives({
  'System.Globalization.CultureInfo.get_TextInfo': (call, receiver) => textInfoOf(call, receiver),
  [`${TEXT_INFO}.get_CultureName`]: (_call, receiver) => stateOf(receiver).culture.name,
  [`${TEXT_INFO}.get_IsReadOnly`]: (_call, receiver) => stateOf(receiver).isReadOnly,
  [`${TEXT_INFO}.get_IsRightToLeft`]: (_call, receiver) => isRightToLeft(stateOf(receiver).culture),
  // .NET keeps each culture's list separator in a data table of its own, which `Intl` has no counterpart of; the
  // invariant culture and Japanese use a comma.
  [`${TEXT_INFO}.get_ListSeparator`]: (call, receiver) => {
    const state = stateOf(receiver);
    if (state.listSeparator !== undefined) return state.listSeparator;
    const { culture } = state;
    if (!culture.isInvariant && culture.twoLetterIsoLanguageName !== 'ja')
      unsupportedCall(call, `カルチャ ${culture.name} の ListSeparator`);
    return ',';
  },
  [`${TEXT_INFO}.set_ListSeparator`]: (_call, receiver, [value]) => {
    const state = stateOf(receiver);
    if (state.isReadOnly) fail('System.InvalidOperationException', 'Instance is read-only.');
    if (value === undefined) failNull('value');
    state.listSeparator = value as string;
    return;
  },
  [`${TEXT_INFO}.ToTitleCase`]: (_call, receiver, [text]) => {
    if (text === undefined) failNull('str');
    const { culture } = stateOf(receiver);
    return toTitleCase(text as string, casingOf(culture), culture.twoLetterIsoLanguageName === 'nl');
  },
  [`${TEXT_INFO}.ToUpper`]: casingNative(true),
  [`${TEXT_INFO}.ToLower`]: casingNative(false),
  [`${TEXT_INFO}.Equals`]: (_call, receiver, [other]) =>
    other instanceof CsObject &&
    other.native instanceof TextInfoState &&
    other.native.culture.name === stateOf(receiver).culture.name,
  // .NET's hash of the culture's name is seeded per process, so programs rely only on equal objects hashing alike.
  [`${TEXT_INFO}.GetHashCode`]: (_call, receiver) => {
    let hash = 0;
    for (const char of stateOf(receiver).culture.name) hash = Math.imul(hash, 31) + (char.codePointAt(0) as number);
    // oxlint-disable-next-line unicorn/prefer-math-trunc -- `| 0` wraps to 32 bits, which Math.trunc does not.
    return hash | 0;
  },
  [`${TEXT_INFO}.ToString`]: (_call, receiver) => `TextInfo - ${stateOf(receiver).culture.name}`,
});

// ---- Categories ----

/** The character a `(char)` or `(string, int)` overload reads: a char's one code unit, or the string's character there. */
function argumentCharacter(args: readonly unknown[]): string {
  if (args.length === 1) return String.fromCodePoint(args[0] as number);
  return charOfString(args[0] as Value, args[1] as number, 'scalar');
}

/**
 * The numeric value of a character, which `char.GetNumericValue`'s table gives for the characters of the Basic
 * Multilingual Plane; a numeric character beyond it, such as a mathematical digit, is rejected as unavailable.
 */
function numericValueOfCharacter(call: NativeCall, char: string): number {
  const code = char.codePointAt(0) as number;
  if (code <= 0xff_ff) return numericValueOf(code);
  if (/\p{N}/u.test(char)) unsupportedCall(call, '基本多言語面の外の数字の数値');
  return -1;
}

const categoryNative: NativeMethod = (_call, _receiver, args) => categoryOf(argumentCharacter(args));

defineNatives({
  'System.Char.GetUnicodeCategory': categoryNative,
  [`${CHAR_UNICODE_INFO}.GetUnicodeCategory(char)`]: categoryNative,
  [`${CHAR_UNICODE_INFO}.GetUnicodeCategory(string, int)`]: categoryNative,
  [`${CHAR_UNICODE_INFO}.GetUnicodeCategory(int)`]: (_call, _receiver, [codePoint]) => {
    const code = codePoint as number;
    if (code < 0 || code > 0x10_ff_ff)
      fail(
        'System.ArgumentOutOfRangeException',
        'Specified argument was out of the range of valid values.',
        'codePoint'
      );
    return categoryOf(String.fromCodePoint(code));
  },
  [`${CHAR_UNICODE_INFO}.GetNumericValue`]: (call, _receiver, args) =>
    numericValueOfCharacter(call, argumentCharacter(args)),
  [`${CHAR_UNICODE_INFO}.GetDecimalDigitValue`]: (call, _receiver, args) => {
    const char = argumentCharacter(args);
    return categoryOf(char) === DECIMAL_DIGIT_NUMBER ? numericValueOfCharacter(call, char) : -1;
  },
});
