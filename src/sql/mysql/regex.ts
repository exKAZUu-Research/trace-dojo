import { SqlRuntimeError, unsupported } from '../errors';
import type { SqlValue } from '../values';
import { mysqlText } from './values';

/** ICU's word characters, which include letters and digits of every script (`東`), unlike JavaScript's `\w`. */
const WORD = String.raw`\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\u200C\u200D`;
const SPACE = String.raw`\t\n\f\r\p{Z}`;

/** ICU's escapes outside a character class that learners use, in JavaScript with ICU's meaning. */
const ESCAPES: Readonly<Record<string, string>> = {
  d: String.raw`\p{Nd}`,
  D: String.raw`\P{Nd}`,
  w: `[${WORD}]`,
  W: `[^${WORD}]`,
  s: `[${SPACE}]`,
  S: `[^${SPACE}]`,
  b: `(?:(?<=[${WORD}])(?![${WORD}])|(?<![${WORD}])(?=[${WORD}]))`,
};

/** ICU's escapes inside a character class that learners use, as members of a JavaScript class. */
const CLASS_ESCAPES: Readonly<Record<string, string>> = {
  d: String.raw`\p{Nd}`,
  D: String.raw`\P{Nd}`,
  w: WORD,
  s: SPACE,
};

/** The other escapes that learners use, which JavaScript reads as ICU does: `\n`, `\r`, `\t` and back references. */
const SAME_ESCAPES = /^[nrt1-9]$/;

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
    // The translation rejects what it does not know first, so a pattern that still fails is one that ICU rejects too.
    throw new SqlRuntimeError(`正規表現「${source}」の書き方に誤りがあります。`);
  }
}

/**
 * A pattern of MySQL's ICU engine in JavaScript's syntax, accepting only what learners use and JavaScript can say with
 * ICU's meaning: the escapes of {@link ESCAPES}, {@link CLASS_ESCAPES} and {@link SAME_ESCAPES}, a backslash before
 * punctuation, and the POSIX classes of {@link POSIX_CLASSES} inside a class. Anything else, such as other escapes,
 * `\p{...}`, inline flags, possessive quantifiers, nested, intersected or subtracted classes, and a POSIX class outside
 * a class, is rejected as unsupported, so that a pattern never matches otherwise than in MySQL.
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
      const escape = regexEscape(next, classStart !== undefined);
      result += escape;
      index++;
    } else if (classStart === undefined) {
      rejectOutsideClass(rest);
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

/** Rejects ICU's inline flags (`(?i)`), possessive quantifiers (`a*+`) and POSIX classes outside a class. */
function rejectOutsideClass(rest: string): void {
  const [character, next, afterNext] = [...rest];
  if (character === '(' && next === '?' && !/[:=!<]/.test(afterNext ?? '')) throw unsupported('正規表現の「(?」');
  if (/[*+?}]/.test(character) && next === '+') throw unsupported(`正規表現の「${character}+」`);
  // ICU reads `[:digit:]` outside a class as the class of digits.
  const posix = /^\[:\w+:\]/.exec(rest);
  if (posix) throw unsupported(`正規表現の「${posix[0]}」`);
}

/** The member of a character class at the start of `rest`: a POSIX class, a character, or the closing `]`. */
function classMember(rest: string, first: boolean): { text: string; length: number; closes: boolean } {
  const posix = /^\[:(\w+):\]/.exec(rest);
  if (posix) {
    const members = POSIX_CLASSES[posix[1]];
    if (members === undefined) throw unsupported(`正規表現の「${posix[0]}」`);
    return { text: members, length: posix[0].length, closes: false };
  }
  // ICU reads `[` in a class as a nested class, `&&` as an intersection and `--` as a difference.
  if (rest.startsWith('[') || rest.startsWith('&&') || rest.startsWith('--')) {
    throw unsupported('正規表現の入れ子や共通部分の文字クラス');
  }
  const character = [...rest][0];
  // A `]` first in a class is a member, as in ICU.
  if (character !== ']') return { text: character, length: 1, closes: false };
  return first ? { text: String.raw`\]`, length: 1, closes: false } : { text: ']', length: 1, closes: true };
}

/** ICU's escape of `character` (after a backslash), in JavaScript's syntax. */
function regexEscape(character: string, inClass: boolean): string {
  if (!/[\p{L}\p{N}]/u.test(character)) return `\\u{${character.codePointAt(0)?.toString(16)}}`;
  const translated = (inClass ? CLASS_ESCAPES : ESCAPES)[character];
  if (translated !== undefined) return translated;
  if (!SAME_ESCAPES.test(character)) throw unsupported(`正規表現の「\\${character}」`);
  return `\\${character}`;
}

/** The number of capturing groups of `regex`. */
export function groupCount(regex: RegExp): number {
  return (new RegExp(`${regex.source}|`, regex.flags.replace('g', '')).exec('')?.length ?? 1) - 1;
}

/**
 * ICU's replacement text for one match, where `groups` holds the whole match and then each group: `$n` takes the group
 * of the most digits that name one, and a backslash makes the next character literal. A `$` that names no group is an
 * error, as in MySQL; `${name}` is not supported.
 */
export function expandReplacement(replacement: string, groups: readonly (string | undefined)[]): string {
  const characters = [...replacement];
  let result = '';
  for (let index = 0; index < characters.length; index++) {
    const character = characters[index];
    if (character === '\\' && index + 1 < characters.length) {
      result += characters[++index];
    } else if (character === '$') {
      const reference = groupReference(characters, index + 1, groups.length);
      if (reference === undefined) {
        throw new SqlRuntimeError(
          `REGEXP_REPLACE の置換文字列「${replacement}」の「$」が、正規表現の組を指していません。`
        );
      }
      result += groups[reference.number] ?? '';
      index = reference.end - 1;
    } else {
      result += character;
    }
  }
  return result;
}

/** The group that the digits from `start` name, taking the most digits that name one of `count` groups. */
function groupReference(
  characters: readonly string[],
  start: number,
  count: number
): { number: number; end: number } | undefined {
  if (characters[start] === '{') throw unsupported('REGEXP_REPLACE の置換文字列の「${」');
  let end = start;
  let number = 0;
  while (/\d/.test(characters[end] ?? '') && number * 10 + Number(characters[end]) < count) {
    number = number * 10 + Number(characters[end]);
    end++;
  }
  return end === start ? undefined : { number, end };
}
