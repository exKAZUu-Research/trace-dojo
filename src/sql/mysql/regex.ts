import { SqlRuntimeError, unsupported } from '../errors';
import type { SqlValue } from '../values';
import { mysqlText } from './values';

/** ICU's word characters, which include letters and digits of every script (`東`), unlike JavaScript's `\w`. */
const WORD = String.raw`\p{L}\p{M}\p{Nd}\p{Pc}‌‍`;
const SPACE = String.raw`\t\n\f\r\p{Z}`;
const VERTICAL_SPACE = String.raw`\n\u000B\f\r\u0085  `;

/** ICU's escapes outside a character class whose JavaScript spelling differs, as JavaScript. */
const ESCAPES: Readonly<Record<string, string>> = {
  d: String.raw`\p{Nd}`,
  D: String.raw`\P{Nd}`,
  w: `[${WORD}]`,
  W: `[^${WORD}]`,
  s: `[${SPACE}]`,
  S: `[^${SPACE}]`,
  v: `[${VERTICAL_SPACE}]`,
  h: String.raw`[\t\p{Zs}]`,
  b: `(?:(?<=[${WORD}])(?![${WORD}])|(?<![${WORD}])(?=[${WORD}]))`,
  B: `(?:(?<=[${WORD}])(?=[${WORD}])|(?<![${WORD}])(?![${WORD}]))`,
  A: '^',
  z: '$',
  Z: String.raw`(?=\n?$)`,
};

/** ICU's escapes inside a character class whose JavaScript spelling differs, as members of a JavaScript class. */
const CLASS_ESCAPES: Readonly<Record<string, string>> = {
  d: String.raw`\p{Nd}`,
  D: String.raw`\P{Nd}`,
  w: WORD,
  s: SPACE,
  v: VERTICAL_SPACE,
  h: String.raw`\t\p{Zs}`,
};

/** Escapes that JavaScript reads as ICU does: control characters, `\xhh`, `\uhhhh`, properties and back references. */
const SAME_ESCAPES = /^[nrtf0xupPck1-9]$/;

/** The POSIX classes of MySQL's regular expressions that learners use, as members of a JavaScript class. */
const POSIX_CLASSES: Readonly<Record<string, string>> = {
  alpha: String.raw`\p{L}`,
  digit: String.raw`\p{Nd}`,
  alnum: String.raw`\p{L}\p{Nd}`,
  upper: String.raw`\p{Lu}`,
  lower: String.raw`\p{Ll}`,
  space: SPACE,
  punct: String.raw`\p{P}`,
  xdigit: '0-9A-Fa-f',
};

/** A regular expression of MySQL, which ignores case as the collation does unless the match type says `c`. */
export function regexOf(
  pattern: Exclude<SqlValue, null>,
  matchType: Exclude<SqlValue, null> | undefined,
  flags = ''
): RegExp {
  let caseInsensitive = true;
  for (const flag of matchType === undefined ? '' : mysqlText(matchType)) {
    if (flag === 'c') caseInsensitive = false;
    else if (flag === 'i') caseInsensitive = true;
    else throw new SqlRuntimeError(`正規表現の指定「${flag}」は、この採点環境では使えません。`);
  }
  const source = mysqlText(pattern);
  const translated = javaScriptRegex(source);
  try {
    return new RegExp(translated, `${flags}u${caseInsensitive ? 'i' : ''}`);
  } catch {
    throw new SqlRuntimeError(`正規表現「${source}」の書き方に誤りがあります。`);
  }
}

/**
 * A pattern of MySQL's ICU engine in JavaScript's syntax, with each escape and POSIX class meaning what it means in
 * ICU. What JavaScript cannot say the same way, such as inline flags, possessive quantifiers, nested or intersected
 * classes and other escapes, is rejected as unsupported, so that a pattern never matches otherwise than in MySQL.
 */
// code-gauge-allow functionCognitiveComplexity -- One scan that tracks escapes and character classes together.
function javaScriptRegex(pattern: string): string {
  const characters = [...pattern];
  let result = '';
  // Where the open character class's members start in `result`, or undefined outside a class.
  let classStart: number | undefined;
  for (let index = 0; index < characters.length; index++) {
    const [character, next] = [characters[index], characters[index + 1]];
    const rest = characters.slice(index, index + 12).join('');
    if (character === '\\' && next !== undefined) {
      const escape = regexEscape(rest, classStart !== undefined);
      result += escape.text;
      index += escape.length - 1;
    } else if (classStart === undefined) {
      rejectOutsideClass(character, next, characters[index + 2]);
      result += character;
      if (character === '[') classStart = result.length + (next === '^' ? 1 : 0);
    } else {
      const member = classMember(rest, result.length === classStart);
      result += member.text;
      index += member.length - 1;
      if (member.closes) classStart = undefined;
    }
  }
  return result;
}

/** Rejects ICU's inline flags (`(?i)`) and possessive quantifiers (`a*+`), which JavaScript lacks. */
function rejectOutsideClass(character: string, next: string | undefined, afterNext: string | undefined): void {
  if (character === '(' && next === '?' && !/[:=!<]/.test(afterNext ?? '')) throw unsupported('正規表現の「(?」');
  if (/[*+?}]/.test(character) && next === '+') throw unsupported(`正規表現の「${character}+」`);
}

/** The member of a character class at the start of `rest`: a POSIX class, a character, or the closing `]`. */
function classMember(rest: string, first: boolean): { text: string; length: number; closes: boolean } {
  const posix = /^\[:(\w+):\]/.exec(rest);
  if (posix) {
    const members = POSIX_CLASSES[posix[1]];
    if (members === undefined) throw unsupported(`正規表現の「${posix[0]}」`);
    return { text: members, length: posix[0].length, closes: false };
  }
  // ICU reads `[` in a class as a nested class, and `&&` as an intersection.
  if (rest.startsWith('[') || rest.startsWith('&&')) throw unsupported('正規表現の入れ子や共通部分の文字クラス');
  const character = [...rest][0];
  // A `]` first in a class is a member, as in ICU.
  if (character !== ']') return { text: character, length: 1, closes: false };
  return first ? { text: String.raw`\]`, length: 1, closes: false } : { text: ']', length: 1, closes: true };
}

/** The ICU escape at the start of `rest` (a backslash and what follows), in JavaScript's syntax. */
function regexEscape(rest: string, inClass: boolean): { text: string; length: number } {
  const character = [...rest][1];
  if (!/[\p{L}\p{N}]/u.test(character)) {
    return { text: `\\u{${character.codePointAt(0)?.toString(16)}}`, length: 2 };
  }
  const braced = /^\\x\{([\dA-Fa-f]{1,6})\}/.exec(rest);
  if (braced) return { text: `\\u{${braced[1]}}`, length: braced[0].length };
  const translated = (inClass ? CLASS_ESCAPES : ESCAPES)[character];
  if (translated !== undefined) return { text: translated, length: 2 };
  if (!SAME_ESCAPES.test(character)) throw unsupported(`正規表現の「\\${character}」`);
  return { text: `\\${character}`, length: 2 };
}
