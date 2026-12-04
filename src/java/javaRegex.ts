// code-gauge-allow-file fileNcss -- Pattern translation shares one scanner, flag state, and source position map.
import propertyAliases from 'unicode-property-value-aliases-ecmascript';

import { JVM_I_CASE_VARIANTS } from '../interpreter/jvmRegexCase';
import { javaRegexBlock } from './regexUnicodeBlocks';

/** A Java regular expression rewritten for JavaScript's `RegExp`. */
export interface TranslatedRegex {
  source: string;
  flags: string;
  patternFlags: string;
  searchCodePoints: boolean;
  asciiBackreferences: ReadonlySet<number>;
  lookbehindCodePoints: ReadonlyMap<number, boolean>;
}

/** A pattern translation error with the position reported by Java's `Pattern`. */
export class RegexTranslationError extends Error {
  constructor(
    readonly description: string,
    /** The index `PatternSyntaxException` reports, or -1 for none. */
    readonly index: number
  ) {
    super(description);
  }
}

export class UnsupportedRegexError extends RegexTranslationError {}

/** The POSIX classes of `java.util.regex.Pattern`, which match ASCII characters only, as `v`-mode classes. */
const POSIX_CLASSES: Record<string, string> = {
  Lower: '[a-z]',
  Upper: '[A-Z]',
  ASCII: String.raw`[\x00-\x7F]`,
  Alpha: '[a-zA-Z]',
  Digit: '[0-9]',
  Alnum: '[a-zA-Z0-9]',
  Punct: String.raw`[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E]`,
  Graph: String.raw`[\x21-\x7E]`,
  Print: String.raw`[\x20-\x7E]`,
  Blank: String.raw`[\x20\t]`,
  Cntrl: String.raw`[\x00-\x1F\x7F]`,
  XDigit: '[0-9a-fA-F]',
  Space: String.raw`[\x20\t\n\x0B\f\r]`,
};

interface ClassSet {
  source: string;
  isAtom?: boolean;
}

/** The `java.lang.Character` classes, such as `\p{javaLowerCase}`, as the Unicode properties that decide them. */
const JAVA_CLASSES: Record<string, string> = {
  L1: String.raw`[\x00-\xFF]`,
  all: String.raw`\p{Any}`,
  javaDefined: String.raw`\p{Assigned}`,
  javaMirrored: String.raw`\p{Bidi_Mirrored}`,
  javaISOControl: String.raw`\p{Cc}`,
  javaIdeographic: String.raw`\p{Ideographic}`,
  javaTitleCase: String.raw`\p{Lt}`,
  javaIdentifierIgnorable: String.raw`[\x00-\x08\x0E-\x1B\x7F-\x9F\p{Cf}]`,
  javaLowerCase: String.raw`\p{Lowercase}`,
  javaUpperCase: String.raw`\p{Uppercase}`,
  javaAlphabetic: String.raw`\p{Alphabetic}`,
  javaLetter: String.raw`\p{L}`,
  javaDigit: String.raw`\p{Nd}`,
  javaLetterOrDigit: String.raw`[\p{L}\p{Nd}]`,
  javaWhitespace: String.raw`[\t-\r\x1C-\x20  -  -    　]`,
  javaSpaceChar: String.raw`\p{Z}`,
};

const scriptNames = new Map<string, string>();
for (const [alias, canonical] of propertyAliases.get('Script') ?? []) {
  scriptNames.set(alias.toUpperCase(), canonical);
  scriptNames.set(canonical.toUpperCase(), canonical);
}

/** The binary properties Java names with `Is`, as in `\p{IsAlphabetic}`. */
const BINARY_PROPERTIES: Record<string, string> = {
  alphabetic: 'Alphabetic',
  ideographic: 'Ideographic',
  letter: 'L',
  lowercase: 'Lowercase',
  uppercase: 'Uppercase',
  titlecase: 'Lt',
  punctuation: 'P',
  control: 'Cc',
  white_space: 'White_Space',
  whitespace: 'White_Space',
  digit: 'Nd',
  join_control: 'Join_Control',
  joincontrol: 'Join_Control',
  emoji: 'Emoji',
  emoji_presentation: 'Emoji_Presentation',
  emoji_modifier: 'Emoji_Modifier',
  emoji_modifier_base: 'Emoji_Modifier_Base',
  emoji_component: 'Emoji_Component',
  extended_pictographic: 'Extended_Pictographic',
  noncharacter_code_point: 'Noncharacter_Code_Point',
  assigned: 'Assigned',
};

const UNICODE_POSIX_CLASSES: Record<string, string> = {
  alpha: String.raw`\p{Alphabetic}`,
  alnum: String.raw`[\p{Alphabetic}\p{Nd}]`,
  blank: String.raw`[\p{Zs}\t]`,
  cntrl: String.raw`\p{Cc}`,
  digit: String.raw`\p{Nd}`,
  graph: String.raw`[^\p{Z}\p{Cc}\p{Cs}\p{Cn}]`,
  lower: String.raw`\p{Lowercase}`,
  print: String.raw`[^\p{Zl}\p{Zp}\p{Cc}\p{Cs}\p{Cn}]`,
  punct: String.raw`\p{P}`,
  space: String.raw`\p{White_Space}`,
  upper: String.raw`\p{Uppercase}`,
  xdigit: String.raw`[\p{Nd}\p{Hex_Digit}]`,
};

const GENERAL_CATEGORY = /^(?:L[Cultmo]?|M[nce]?|N[dlo]?|P[cdseifo]?|S[mcko]?|Z[slp]?|C[cfsno]?)$/;
const CASED_LETTER_CATEGORIES = new Set(['Lu', 'Ll', 'Lt']);
const CASED_LETTERS = String.raw`\p{LC}`;
const CASED_CHARACTERS = String.raw`[\p{Lowercase}\p{Uppercase}\p{Lt}]`;
const LOWERCASE_SHARP_S = 0xdf;
const SHARP_S_LITERAL = literal(LOWERCASE_SHARP_S);

/** Java's predefined classes that JavaScript reads differently, as `v`-mode classes. */
const ESCAPED_CLASSES: Record<string, string> = {
  s: String.raw`[\x20\t\n\x0B\f\r]`,
  S: String.raw`[^\x20\t\n\x0B\f\r]`,
  h: String.raw`[\x20\t\xA0 ᠎ -   　]`,
  H: String.raw`[^\x20\t\xA0 ᠎ -   　]`,
  v: String.raw`[\n\x0B\f\r\x85  ]`,
  V: String.raw`[^\n\x0B\f\r\x85  ]`,
  d: String.raw`\d`,
  D: String.raw`\D`,
  w: String.raw`\w`,
  W: String.raw`\W`,
};

/** Java's character escapes, as the characters they stand for. */
const ESCAPED_CHARACTERS: Record<string, number> = { t: 9, n: 10, r: 13, f: 12, a: 7, e: 27 };

/** Java's line terminators, which end a line for `.`, `^`, and `$`; UNIX_LINES (`d`) keeps `\n` only. */
const LINE_TERMINATORS = String.raw`\n\r\x85\u2028\u2029`;
/** What `\R` matches: a line terminator, a vertical tab, or a form feed. */
const LINEBREAK = String.raw`(?:\r\n|[\n\x0B\f\r\x85\u2028\u2029])`;

/**
 * Rewrites a Java regular expression for `RegExp` with the `v` flag, reading it token by token as
 * `java.util.regex.Pattern` does: classes with nesting and `&&` intersection, POSIX, `java*` and Unicode property
 * classes, Java's escapes, embedded flags anywhere, comments mode, and `\Q...\E` quoting. A construct JavaScript
 * cannot express, such as an atomic group or a possessive quantifier, throws {@link UnsupportedRegexError}.
 *
 * @param isWhole Whether the expression must match the whole input, as `String.matches` requires.
 */
export function translateJavaRegex(pattern: string, isWhole: boolean): TranslatedRegex {
  const translator = new Translator(expandQuotedLiterals(pattern));
  const translated = translator.translate();
  const prefix = '^(?:';
  return {
    ...translated,
    source: isWhole ? String.raw`${prefix}${translated.source})(?![\s\S])` : translated.source,
    flags: `${translated.flags}v`,
    asciiBackreferences: isWhole
      ? new Set([...translated.asciiBackreferences].map((offset) => offset + prefix.length))
      : translated.asciiBackreferences,
    lookbehindCodePoints: isWhole
      ? new Map(
          [...translated.lookbehindCodePoints].map(([offset, byCodePoint]) => [offset + prefix.length, byCodePoint])
        )
      : translated.lookbehindCodePoints,
  };
}

/** The group state each embedded flag sets, as `(?s)` sets DOTALL. */
const GROUP_FLAGS: Record<
  string,
  'isComments' | 'isMultiline' | 'isDotAll' | 'isUnixLines' | 'isCaseInsensitive' | 'isUnicodeCase'
> = {
  x: 'isComments',
  m: 'isMultiline',
  s: 'isDotAll',
  d: 'isUnixLines',
  i: 'isCaseInsensitive',
  u: 'isUnicodeCase',
};

interface Group {
  hasVariablePaths?: boolean;
  hasUnknownWidth?: boolean;
  isLookbehind?: boolean;
  wrapsAssertion: boolean;
  foldsAtEntry: boolean;
  isComments: boolean;
  isMultiline: boolean;
  isDotAll: boolean;
  isUnixLines: boolean;
  isCaseInsensitive: boolean;
  isUnicodeCase: boolean;
}

/** Whether a group lets JavaScript's `i` flag fold case, which then folds all of Unicode as UNICODE_CASE does. */
function foldsUnicodeCase(group: Group): boolean {
  return group.isCaseInsensitive && group.isUnicodeCase;
}

function scopedCaseModifier(before: boolean, after: boolean): string {
  if (before === after) return '';
  return after ? 'i' : '-i';
}

function reopenCaseScope(group: Group): string {
  const modifier = scopedCaseModifier(group.foldsAtEntry, foldsUnicodeCase(group));
  return modifier ? `(?${modifier}:` : '';
}

function closeCaseScope(group: Group): string {
  return group.foldsAtEntry === foldsUnicodeCase(group) ? '' : ')';
}

class Translator {
  private index = 0;
  private readonly groups: Group[] = [
    {
      wrapsAssertion: false,
      foldsAtEntry: false,
      isComments: false,
      isMultiline: false,
      isDotAll: false,
      isUnixLines: false,
      isCaseInsensitive: false,
      isUnicodeCase: false,
    },
  ];
  private readonly parts: string[] = [];
  private translatedLength = 0;
  private lastClosedGroup?: Group;
  private readonly asciiBackreferences = new Set<number>();
  private readonly lookbehindCodePoints = new Map<number, boolean>();
  private readonly lastSurrogate: number;
  /** Whether the last token is one a quantifier may follow, which the start of the pattern is not. */
  private canRepeat = false;
  /** The capturing groups opened so far, which back references may refer to. */
  private capturingGroups = 0;
  private readonly groupNames = new Set<string>();
  private searchCodePoints: boolean;
  private literalCount = 0;
  private firstLiteralFolds = false;
  private lastLiteralFolds = false;
  private firstLiteralIndex = 0;
  private lastLiteralIndex = 0;

  constructor(private readonly pattern: string) {
    // Pattern chooses its StartS search node for raw surrogates or a supplementary character predicate. Dot is special.
    this.lastSurrogate = lastSurrogateOffset(pattern);
    this.searchCodePoints = this.lastSurrogate >= 0;
  }

  translate(): TranslatedRegex {
    const flags = this.leadingFlags();
    this.current().foldsAtEntry = foldsUnicodeCase(this.current());
    while (this.index < this.pattern.length) {
      this.skipIgnoredComments();
      if (this.index === this.pattern.length) break;
      const part = this.atom();
      this.parts.push(part);
      this.translatedLength += part.length;
    }
    this.finishLiterals();
    if (this.groups.length > 1) this.fail('Unclosed group');
    if (this.index > this.pattern.length) this.fail('Unexpected internal error', this.index - 1);
    return {
      source: this.parts.join('') + closeCaseScope(this.current()),
      flags,
      patternFlags: Object.entries(GROUP_FLAGS)
        .filter(([, field]) => this.current()[field])
        .map(([flag]) => flag)
        .join(''),
      searchCodePoints: this.searchCodePoints,
      asciiBackreferences: this.asciiBackreferences,
      lookbehindCodePoints: this.lookbehindCodePoints,
    };
  }

  /**
   * Reads the flag groups at the start, such as `(?i)(?s)`, which hold for the whole expression; JavaScript gets
   * only `i`, for Unicode case folding, as the translation spells out what the other flags change.
   */
  private leadingFlags(): string {
    for (let match = /^\(\?([a-zA-Z]+)\)/.exec(this.rest()); match; match = /^\(\?([a-zA-Z]+)\)/.exec(this.rest())) {
      for (const flag of match[1] as string) this.setGroupFlag(this.current(), flag, true);
      this.index += match[0].length;
    }
    return foldsUnicodeCase(this.current()) ? 'i' : '';
  }

  private rest(): string {
    return this.pattern.slice(this.index);
  }

  private current(): Group {
    return this.groups.at(-1) as Group;
  }

  private fail(reason: string, index = this.index): never {
    const supplementary = index > 0 ? this.pattern.slice(0, index).match(/[\u{10000}-\u{10FFFF}]/gu) : undefined;
    throw new RegexTranslationError(reason, index - (supplementary?.length ?? 0));
  }

  /** Translates the next token outside a class. */
  // code-gauge-allow functionNcss -- The token cases share the scanner cursor and Java escape rules.
  private atom(): string {
    const point = this.pattern.codePointAt(this.index) as number;
    const char = String.fromCodePoint(point);
    this.index += char.length;
    if (!'*+?{'.includes(char)) this.lastClosedGroup = undefined;
    this.checkQuantifier(char);
    if ('[()*+?{$^.|'.includes(char)) this.finishLiterals('*+?{'.includes(char));
    switch (char) {
      case '\\': {
        return this.escape();
      }
      case '[': {
        return this.characterClass().source;
      }
      case '(': {
        return this.openGroup();
      }
      case ')': {
        return this.closeGroup();
      }
      case '*':
      case '+':
      case '?': {
        return this.quantified(char + this.quantifierSuffix(), char === '?', true);
      }
      case '{': {
        return this.braceQuantifier();
      }
      case '$':
      case '^': {
        return this.lineAnchor(char);
      }
      case '.': {
        return this.anyCharacter();
      }
      case '|': {
        const group = this.current();
        group.hasVariablePaths = true;
        return `${closeCaseScope(group)}|${reopenCaseScope(group)}`;
      }
      default: {
        return this.literal(point);
      }
    }
  }

  private quantified(suffix: string, optional: boolean, variableCount: boolean): string {
    const group = this.current();
    if (variableCount) group.hasVariablePaths = true;
    if (!optional && this.lastClosedGroup?.hasVariablePaths) group.hasUnknownWidth = true;
    this.lastClosedGroup = undefined;
    let index = this.parts.length - 1;
    while (this.parts[index] === ')') index--;
    if (this.parts[index] !== LINEBREAK) return suffix;
    const wrappers = this.parts.length - 1 - index;
    // Pattern can backtrack inside an optional group, but a counted line-break atom consumes CRLF together.
    if (optional && wrappers > 0) return suffix;
    for (let offset = 1; offset <= wrappers; offset++) {
      if (!/^\((?:\?(?:[i-]*:|<[A-Za-z][A-Za-z0-9]*>))?$/.test(this.parts[index - offset] ?? '')) return suffix;
    }
    const repeated = String.raw`(?:\r\n|\r(?!\n)|[\n\x0B\f\x85\u2028\u2029])`;
    this.parts[index] = repeated;
    this.translatedLength += repeated.length - LINEBREAK.length;
    return suffix;
  }

  private checkQuantifier(char: string): void {
    const canRepeat = this.canRepeat;
    // Only a quantifier, `|`, and a group's opening leave nothing for a quantifier to repeat.
    this.canRepeat = !'*+?{|('.includes(char);
    if ('*+?'.includes(char) && !canRepeat) this.fail(`Dangling meta character '${char}'`, this.index - 1);
  }

  /** Where `^` or `$` matches, at the input's bounds or, with MULTILINE, at its lines'. */
  private lineAnchor(char: '^' | '$'): string {
    // A group lets a quantifier follow, as Java allows and JavaScript does not for a bare assertion.
    if (!this.current().isMultiline) return `(?:${char === '^' ? '^' : this.inputEnd()})`;
    return `(?:${char === '^' ? this.lineStart() : this.lineEnd()})`;
  }

  /** What `.` matches: any character but a line terminator, unless DOTALL. */
  private anyCharacter(): string {
    const group = this.current();
    if (group.isDotAll) return String.raw`[\s\S]`;
    return group.isUnixLines ? String.raw`[^\n]` : `[^${LINE_TERMINATORS}]`;
  }

  /** Where `$` matches without MULTILINE, and `\Z`: at the end, or before a line terminator that ends the input. */
  private inputEnd(): string {
    if (this.current().isUnixLines) return String.raw`(?=\n?(?![\s\S]))`;
    // Not between the CR and LF of a final CRLF, which is one terminator.
    return String.raw`(?=(?:\r\n|[${LINE_TERMINATORS}])?(?![\s\S]))(?!(?<=\r)\n)`;
  }

  /** Where `$` matches with MULTILINE: before any line terminator, but not between `\r` and `\n`, or at the end. */
  private lineEnd(): string {
    if (this.current().isUnixLines) return String.raw`(?=\n|(?![\s\S]))`;
    return String.raw`(?:(?=[\r\x85\u2028\u2029]|(?![\s\S]))|(?<!\r)(?=\n))`;
  }

  /** Where `^` matches with MULTILINE: at the start, or after a line terminator that does not end the input. */
  private lineStart(): string {
    const after = this.current().isUnixLines ? String.raw`\n` : String.raw`[\n\x85\u2028\u2029]|\r(?!\n)`;
    // An empty input has no line to start, which MULTILINE's `^` matches only before a character.
    return String.raw`(?:^|(?<=${after}))(?=[\s\S])`;
  }

  /** A character outside a class, which ASCII-only case insensitivity matches in either case. */
  private literal(point: number): string {
    this.searchCodePoints ||= point > 0xff_ff || (point >= 0xd8_00 && point <= 0xdf_ff);
    this.lastLiteralIndex = this.parts.length;
    this.lastLiteralFolds = this.unicodeCasePredicate(point);
    if (this.literalCount === 0) {
      this.firstLiteralIndex = this.lastLiteralIndex;
      this.firstLiteralFolds = this.lastLiteralFolds;
    }
    this.literalCount++;
    if (foldsUnicodeCase(this.current()) && JVM_I_CASE_VARIANTS.includes(point))
      return `[${JVM_I_CASE_VARIANTS.map(literal).join('')}]`;
    const other = this.otherCase(point);
    return other === undefined ? literal(point) : `[${literal(point)}${literal(other)}]`;
  }

  private finishLiterals(repeatsLast = false): void {
    // Pattern uses a BMP slice for adjacent literals. A quantifier makes the final literal a separate atom.
    const sliceLength = this.literalCount - Number(repeatsLast && this.literalCount > 1);
    this.searchCodePoints ||= (sliceLength === 1 && this.firstLiteralFolds) || (repeatsLast && this.lastLiteralFolds);
    if (sliceLength === 1) this.keepSharpSSingletonExact(this.firstLiteralIndex);
    if (repeatsLast && this.literalCount > 1) this.keepSharpSSingletonExact(this.lastLiteralIndex);
    this.literalCount = 0;
    this.lastLiteralFolds = false;
  }

  private keepSharpSSingletonExact(index: number): void {
    if (this.parts[index] !== SHARP_S_LITERAL || !foldsUnicodeCase(this.current())) return;
    const exact = this.exactClassSet(SHARP_S_LITERAL).source;
    this.parts[index] = exact;
    this.translatedLength += exact.length - SHARP_S_LITERAL.length;
  }

  private unicodeCasePredicate(point: number): boolean {
    if (!foldsUnicodeCase(this.current())) return false;
    const character = String.fromCodePoint(point);
    const upper = character.toUpperCase();
    return [...upper].length === 1 ? upper !== upper.toLowerCase() : /\p{Lt}/iu.test(character);
  }

  /** The other case of an ASCII letter while case is ignored for ASCII only, as Java's `i` without `u` does. */
  private otherCase(point: number): number | undefined {
    const group = this.current();
    if (!group.isCaseInsensitive || group.isUnicodeCase) return undefined;
    if (point >= 0x61 && point <= 0x7a) return point - 32;
    return point >= 0x41 && point <= 0x5a ? point + 32 : undefined;
  }

  private skipIgnoredComments(group = this.current()): void {
    if (!group.isComments) return;
    while (this.index < this.pattern.length) {
      const char = this.pattern[this.index];
      if (/[\t-\r ]/.test(char)) {
        this.index++;
      } else if (char === '#') {
        const lineEnd = group.isUnixLines ? /\n/g : /[\n\r\u0085\u2028\u2029]/g;
        lineEnd.lastIndex = this.index + 1;
        this.index = lineEnd.exec(this.pattern)?.index ?? this.pattern.length;
      } else {
        return;
      }
    }
  }

  /** The `?` of a lazy quantifier, or a failure for Java's possessive `+`, which JavaScript lacks. */
  private quantifierSuffix(): string {
    this.skipIgnoredComments();
    const next = this.pattern[this.index];
    if (next === '+') throw new UnsupportedRegexError('Possessive quantifiers are not supported', this.index);
    if (next !== '?') return '';
    this.index++;
    return '?';
  }

  private braceQuantifier(): string {
    const minimum = this.repetitionCount();
    if (minimum === undefined) this.fail('Illegal repetition');
    const hasRange = this.pattern[this.index] === ',';
    let maximum: number | undefined = minimum;
    if (hasRange) {
      this.index++;
      this.skipIgnoredComments();
      maximum = this.repetitionCount();
    }
    if (this.pattern[this.index] !== '}') this.fail('Unclosed counted closure');
    if (maximum !== undefined && maximum < minimum) this.fail('Illegal repetition range');
    this.index++;
    const bounds = hasRange ? `${minimum},${maximum ?? ''}` : String(minimum);
    return this.quantified(
      `{${bounds}}${this.quantifierSuffix()}`,
      minimum === 0 && maximum === 1,
      minimum !== maximum
    );
  }

  private repetitionCount(): number | undefined {
    let count: number | undefined;
    while (this.index < this.pattern.length) {
      const digit = (this.pattern.codePointAt(this.index) ?? 0) - 0x30;
      if (digit < 0 || digit > 9) break;
      count = (count ?? 0) * 10 + digit;
      if (count > 0x7f_ff_ff_ff) this.fail('Illegal repetition range');
      this.index++;
      this.skipIgnoredComments();
    }
    return count;
  }

  private openGroup(): string {
    this.skipIgnoredComments();
    const current = this.current();
    const group: Group = { ...current, wrapsAssertion: false, foldsAtEntry: foldsUnicodeCase(current) };
    if (this.pattern[this.index] !== '?') {
      this.capturingGroups++;
      this.enterGroup(group);
      return '(';
    }
    const kind = this.pattern[++this.index];
    switch (kind) {
      case ':':
      case '=':
      case '!': {
        this.index++;
        return this.openPlainGroup(group, `?${kind}`);
      }
      case '<': {
        this.index++;
        const first = this.readSignificantCharacter();
        if (first === '=' || first === '!') return this.openPlainGroup(group, `?<${first}`);
        const name = this.readGroupName(first);
        return this.openPlainGroup(group, `?<${name}>`, name);
      }
      case '>': {
        throw new UnsupportedRegexError('Atomic groups are not supported', this.index - 1);
      }
      case '$':
      case '@': {
        this.fail('Unknown group type');
      }
      default: {
        return this.openFlagGroup(group);
      }
    }
  }

  private enterGroup(group: Group): void {
    group.hasVariablePaths = false;
    group.hasUnknownWidth = false;
    group.isLookbehind = false;
    this.groups.push(group);
  }

  private openFlagGroup(group: Group): string {
    const foldedBefore = foldsUnicodeCase(group);
    this.readGroupFlags(group, true);
    if (this.pattern[this.index] === '-') {
      this.index++;
      this.readGroupFlags(group, false);
    }
    const end = this.pattern[this.index];
    if (end !== ':' && end !== ')') this.fail('Unknown inline modifier');
    this.index++;
    const foldedAfter = foldsUnicodeCase(group);
    if (end === ':') {
      group.foldsAtEntry = foldedAfter;
      this.enterGroup(group);
      return `(?${scopedCaseModifier(foldedBefore, foldedAfter)}:`;
    }
    const current = this.current();
    const close = closeCaseScope(current);
    Object.assign(current, group, { wrapsAssertion: current.wrapsAssertion, foldsAtEntry: current.foldsAtEntry });
    return foldedBefore === foldedAfter ? '' : close + reopenCaseScope(current);
  }

  private readGroupFlags(group: Group, isOn: boolean): void {
    for (;;) {
      this.skipIgnoredComments(group);
      const flag = this.pattern[this.index];
      if (flag === undefined || !(Object.hasOwn(GROUP_FLAGS, flag) || flag === 'c' || flag === 'U')) return;
      this.setGroupFlag(group, flag, isOn);
      this.index++;
    }
  }

  private openPlainGroup(group: Group, prefix: string, name?: string): string {
    if (name !== undefined) {
      if (this.groupNames.has(name)) {
        this.fail(`Named capturing group <${name}> is already defined`, this.index - 1);
      }
      this.capturingGroups++;
      this.groupNames.add(name);
    }
    // Java can quantify an assertion directly. Unicode-mode JavaScript can only quantify a group around it.
    const assertion = name === undefined && prefix !== '?:';
    const wrapper = assertion ? '(?:' : '';
    group.wrapsAssertion = assertion;
    if (assertion && prefix.startsWith('?<')) {
      // Pattern selects BehindS if the source suffix after the prefix contains a raw surrogate.
      this.lookbehindCodePoints.set(this.translatedLength + wrapper.length, this.index <= this.lastSurrogate);
    }
    this.enterGroup(group);
    group.isLookbehind = assertion && prefix.startsWith('?<');
    return `${wrapper}(${prefix}`;
  }

  private setGroupFlag(group: Group, flag: string, isOn: boolean): void {
    const field = GROUP_FLAGS[flag];
    if (flag === 'c' || flag === 'U') throw new UnsupportedRegexError(`Unsupported flag ${flag}`, this.index);
    if (!field) this.fail(`Unsupported flag ${flag}`);
    group[field] = isOn;
  }

  private closeGroup(): string {
    // Pattern reports an unmatched `)` one character before it, and with no index at the start.
    if (this.groups.length === 1) this.fail("Unmatched closing ')'", this.index - 2);
    const group = this.groups.pop() as Group;
    if (group.isLookbehind && group.hasUnknownWidth)
      this.fail('Look-behind group does not have an obvious maximum length', this.index - 2);
    if (!group.wrapsAssertion) {
      this.lastClosedGroup = group;
      const parent = this.current();
      parent.hasVariablePaths ||= group.hasVariablePaths;
      parent.hasUnknownWidth ||= group.hasUnknownWidth;
    }
    return closeCaseScope(group) + (group.wrapsAssertion ? '))' : ')');
  }

  /**
   * Translates `\\1` and on, a reference to a group opened before it: Java takes further digits only while the number
   * stays within the groups opened so far, and a reference to a group that does not exist never matches.
   */
  private backReference(): string {
    this.current().hasUnknownWidth = true;
    let group = Number(this.pattern[this.index]);
    this.index++;
    for (let next = this.pattern[this.index]; next !== undefined && /\d/.test(next); next = this.pattern[this.index]) {
      const longer = group * 10 + Number(next);
      if (longer > this.capturingGroups) break;
      group = longer;
      this.index++;
    }
    if (group > this.capturingGroups) return '(?!)';
    this.markBackreference('(?:'.length);
    return `(?:\\${group})`;
  }

  private markBackreference(offset = 0): void {
    const { isCaseInsensitive, isUnicodeCase } = this.current();
    if (isCaseInsensitive && !isUnicodeCase) this.asciiBackreferences.add(this.translatedLength + offset);
  }

  /** Translates the escape after a backslash outside a class. */
  // code-gauge-allow functionNcss -- One case per anchor or reference, which only exist outside classes.
  private escape(): string {
    const char = this.pattern[this.index];
    if (char !== undefined && /[bBAzZRk1-9]/.test(char)) this.finishLiterals();
    switch (char) {
      case 'b':
      case 'B': {
        if (char === 'b' && this.rest().startsWith('b{g}'))
          throw new UnsupportedRegexError('Grapheme boundaries are not supported', this.index);
        this.index++;
        return `(?:${this.asciiWordAtom(`\\${char}`)})`;
      }
      case 'A': {
        this.index++;
        return '(?:^)';
      }
      case 'z': {
        this.index++;
        return String.raw`(?:(?![\s\S]))`;
      }
      case 'Z': {
        this.index++;
        return `(?:${this.inputEnd()})`;
      }
      case 'R': {
        this.index++;
        return LINEBREAK;
      }
      case 'G':
      case 'X': {
        throw new UnsupportedRegexError(`Escape \\${char} is not supported`, this.index);
      }
      case 'k': {
        this.index++;
        if (this.readSignificantCharacter() !== '<')
          this.fail(String.raw`\k is not followed by '<' for named capturing group`, this.index - 1);
        const name = this.readGroupName(this.readSignificantCharacter());
        if (!this.groupNames.has(name)) this.fail(`named capturing group <${name}> does not exist`, this.index - 1);
        this.current().hasUnknownWidth = true;
        this.markBackreference();
        return `\\k<${name}>`;
      }
      default: {
        if (char !== undefined && /[1-9]/.test(char)) return this.backReference();
        return this.classEscape().source;
      }
    }
  }

  private readGroupName(first: string | undefined): string {
    if (first === undefined || !/[a-zA-Z]/.test(first))
      this.fail('capturing group name does not start with a Latin letter', this.index - 1);
    let name = first;
    let next = this.readSignificantCharacter();
    while (next !== undefined && /[a-zA-Z0-9]/.test(next)) {
      name += next;
      next = this.readSignificantCharacter();
    }
    if (next !== '>') this.fail("named capturing group is missing trailing '>'", this.index - 1);
    return name;
  }

  /**
   * Translates an escape that stands for a set or a character, valid inside a class too: a predefined or property
   * class, or a character, which a range may use as an end.
   */
  private classEscape(): ClassSet {
    const char = this.pattern[this.index];
    if (char === undefined) this.fail('Unescaped trailing backslash');
    this.index++;
    if (char === 'p' || char === 'P') {
      this.finishLiterals();
      return this.property(char === 'P');
    }
    const predefined = ESCAPED_CLASSES[char];
    if (predefined !== undefined) {
      this.finishLiterals();
      this.searchCodePoints ||= 'DSWHV'.includes(char);
      if (char !== 'w' && char !== 'W') return { source: predefined };
      return this.exactClassSet(predefined);
    }
    return { source: this.literal(this.escapedCharacter(char)) };
  }

  private asciiWordAtom(atom: string): string {
    return foldsUnicodeCase(this.current()) ? `(?-i:${atom})` : atom;
  }

  private escapedCharacter(char: string): number {
    const known = ESCAPED_CHARACTERS[char];
    if (known !== undefined) return known;
    switch (char) {
      case 'N': {
        if (!/^\{\s*[^{}\s][^{}]*\}/.test(this.rest())) this.fail('Invalid Unicode character name');
        throw new UnsupportedRegexError('Unicode character names are not supported', this.index);
      }
      case 'x': {
        return this.hexEscape();
      }
      case 'u': {
        return this.unicodeEscape();
      }
      case '0': {
        return this.octalEscape();
      }
      case 'c': {
        if (this.index >= this.pattern.length) this.fail('Illegal control escape sequence', this.index - 1);
        this.skipIgnoredComments();
        // JVM's control reader consumes an end sentinel after ignored text, so the enclosing construct reports EOF.
        const control = this.pattern.codePointAt(this.index) ?? 0;
        this.index += control > 0xff_ff ? 2 : 1;
        return control ^ 64;
      }
      default: {
        // A backslash quotes any character that is not a letter or digit.
        if (/[a-zA-Z0-9]/.test(char)) this.fail('Illegal/unsupported escape sequence', this.index - 1);
        return char.codePointAt(0) as number;
      }
    }
  }
  private hexEscape(): number {
    const start = this.readSignificantCharacter();
    const error = 'Illegal hexadecimal escape sequence';
    if (start !== '{') {
      const first = this.hexDigit(start, error);
      return first * 16 + this.hexDigit(this.readSignificantCharacter(), error);
    }
    this.skipIgnoredComments();
    if (Number.isNaN(Number.parseInt(this.pattern[this.index] ?? '', 16))) this.fail(error, this.index - 1);
    let point = 0;
    for (let char = this.readSignificantCharacter(); char !== '}'; char = this.readSignificantCharacter()) {
      point = point * 16 + this.hexDigit(char, 'Unclosed hexadecimal escape sequence');
      if (point > 0x10_ff_ff) this.fail('Hexadecimal codepoint is too big', this.index - 1);
    }
    return point;
  }

  private octalEscape(): number {
    let value = Number.parseInt(this.readSignificantCharacter() ?? '', 8);
    if (Number.isNaN(value)) this.fail('Illegal octal escape sequence', this.index - 1);
    const limit = value <= 3 ? 3 : 2;
    for (let count = 1; count < 3; count++) {
      this.skipIgnoredComments();
      const digit = Number.parseInt(this.pattern[this.index] ?? '', 8);
      if (Number.isNaN(digit) || count === limit) break;
      this.index++;
      value = value * 8 + digit;
    }
    return value;
  }

  private unicodeEscape(): number {
    const first = this.readUnicodeUnit();
    if (first < 0xd8_00 || first > 0xdb_ff) return first;
    const end = this.index;
    if (this.readSignificantCharacter() === '\\' && this.readSignificantCharacter() === 'u') {
      const low = this.readUnicodeUnit();
      if (low >= 0xdc_00 && low <= 0xdf_ff) return 0x1_00_00 + (first - 0xd8_00) * 0x4_00 + (low - 0xdc_00);
    }
    this.index = end;
    return first;
  }

  private readUnicodeUnit(): number {
    let unit = 0;
    for (let count = 0; count < 4; count++) {
      unit = unit * 16 + this.hexDigit(this.readSignificantCharacter(), 'Illegal Unicode escape sequence');
    }
    return unit;
  }

  private hexDigit(char: string | undefined, error: string): number {
    const digit = Number.parseInt(char ?? '', 16);
    if (Number.isNaN(digit)) this.fail(error, this.index - 1);
    return digit;
  }

  private readSignificantCharacter(): string | undefined {
    this.skipIgnoredComments();
    return this.pattern[this.index++];
  }

  /** Translates `\p{Name}`, `\pL`, or their negations, after the `p` or `P`. */
  private property(isNegated: boolean): ClassSet {
    const name = this.readPropertyName();
    const posix = name === 'IsASCII' ? POSIX_CLASSES.ASCII : POSIX_CLASSES[name];
    this.searchCodePoints ||= isNegated || posix === undefined;
    const { isCaseInsensitive } = this.current();
    const foldsAscii = isCaseInsensitive && (name === 'Lower' || name === 'Upper');
    const javaClass =
      isCaseInsensitive && (name === 'javaLowerCase' || name === 'javaUpperCase' || name === 'javaTitleCase')
        ? CASED_CHARACTERS
        : JAVA_CLASSES[name];
    const set = foldsAscii ? '[a-zA-Z]' : (posix ?? javaClass ?? this.unicodeClass(name));
    return this.exactClassSet(isNegated ? `[^${set}]` : set);
  }

  private readPropertyName(): string {
    this.skipIgnoredComments();
    if (this.pattern[this.index] !== '{') {
      const name = String.fromCodePoint(this.pattern.codePointAt(this.index) ?? 0);
      this.index += name.length;
      return name;
    }
    this.index++;
    this.skipIgnoredComments();
    const start = this.index;
    for (
      let character = this.readSignificantCharacter();
      character !== '}';
      character = this.readSignificantCharacter()
    ) {
      if (character === undefined) this.fail('Unclosed character family', this.index - 1);
    }
    const name = this.pattern.slice(start, this.index - 1);
    if (name.length === 0) this.fail('Empty character family', this.index - 1);
    return name;
  }

  private unicodeClass(name: string): string {
    const propertyName = name.replace(/^[a-z_]+=/i, (key) => key.toLowerCase());
    const block = /^(?:In|(?:block|blk)=)(.+)$/.exec(propertyName)?.[1];
    if (block !== undefined) {
      return javaRegexBlock(block) ?? this.fail(`Unknown character property name {${name}}`, this.index - 1);
    }
    if (/^java(?:Java|Unicode)Identifier(?:Start|Part)$/.test(name))
      throw new UnsupportedRegexError(`Unsupported character property ${name}`, this.index - 1);
    if (name.startsWith('Is')) {
      const alias = name.slice(2).toLowerCase();
      if (this.current().isCaseInsensitive && /^(?:lower(?:case)?|upper(?:case)?|titlecase)$/.test(alias))
        return CASED_CHARACTERS;
      if (alias === 'hexdigit' || alias === 'hex_digit') return UNICODE_POSIX_CLASSES.xdigit;
      if (alias === 'word') return String.raw`[\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\p{Join_Control}]`;
      const posix = UNICODE_POSIX_CLASSES[alias];
      if (posix) return posix;
    }
    const property = this.unicodeProperty(propertyName, name);
    return this.current().isCaseInsensitive && CASED_LETTER_CATEGORIES.has(property)
      ? CASED_LETTERS
      : `\\p{${property}}`;
  }

  private exactClassSet(source: string): ClassSet {
    return foldsUnicodeCase(this.current()) ? { source: `(?-i:${source})`, isAtom: true } : { source };
  }

  /** The name JavaScript gives a Unicode property that Java names, as `IsLatin` for the script `Latin`. */
  private unicodeProperty(name: string, original: string): string {
    const bare = name.replace(/^(?:Is|gc=|general_category=)/, '');
    if (GENERAL_CATEGORY.test(bare)) return bare;
    const binary = name.startsWith('Is') ? BINARY_PROPERTIES[bare.toLowerCase()] : undefined;
    if (binary !== undefined) return binary;
    const script = /^(?:Is|script=|sc=)(\w+)$/.exec(name)?.[1];
    const canonical = script && scriptNames.get(script.toUpperCase());
    if (canonical) return `Script=${canonical}`;
    return this.fail(`Unknown character property name {${original}}`, this.index - 1);
  }

  /**
   * Translates a class after its `[`: a union of characters, ranges, escapes, and nested classes, whose operands
   * `&&` intersects, as in `[a-z&&[^aeiou]]`.
   */
  private characterClass(): ClassSet {
    this.skipIgnoredComments();
    const isNegated = this.pattern[this.index] === '^';
    this.searchCodePoints ||= isNegated;
    if (isNegated) this.index++;
    this.skipIgnoredComments();
    const operands: ClassSet[][] = [this.pattern[this.index] === ']' ? [this.classRangeItem()] : []];
    for (;;) {
      this.skipIgnoredComments();
      const char = this.pattern[this.index];
      if (char === undefined) this.fail('Unclosed character class', this.index - 1);
      if (char === ']') {
        this.index++;
        break;
      }
      if (this.consumeClassIntersection()) {
        operands.push([]);
        continue;
      }
      const union = operands.at(-1) as ClassSet[];
      if (char === '[') {
        this.index++;
        union.push(this.characterClass());
      } else {
        union.push(this.classRangeItem());
      }
    }
    const unions = operands.filter((items) => items.length > 0);
    if (unions.length === 0) this.fail('Empty character class');
    return joinClassSets(unions, isNegated);
  }

  private classRangeItem(): ClassSet {
    const start = this.classCharacter();
    if (typeof start !== 'number') return start;
    this.skipIgnoredComments();
    const afterDash = this.pattern[this.index + 1];
    if (this.pattern[this.index] !== '-' || afterDash === ']' || afterDash === '[') return this.singleClassItem(start);
    this.index++;
    this.skipIgnoredComments();
    const isEscapedEndpoint = this.pattern[this.index] === '\\';
    const end = this.classCharacter('Illegal character range');
    if (typeof end !== 'number' || end < start) {
      // OpenJDK peeks past a literal endpoint before comparing the bounds. An escape advances its own cursor.
      if (!isEscapedEndpoint) this.skipIgnoredComments();
      this.fail('Illegal character range', this.index - 1);
    }
    if (end < 128 && foldsUnicodeCase(this.current())) {
      this.searchCodePoints = true;
      return this.exactClassSet(`[${asciiFoldedRange(start, end)}]`);
    }
    return { source: this.classRange(start, end, true) };
  }

  private consumeClassIntersection(): boolean {
    if (this.pattern[this.index] !== '&') return false;
    this.index++;
    this.skipIgnoredComments();
    if (this.pattern[this.index] === '&') {
      this.index++;
      return true;
    }
    // OpenJDK backs up one raw character after peeking, which can leave the ampersand behind in COMMENTS mode.
    this.index--;
    this.skipIgnoredComments();
    return false;
  }

  private singleClassItem(point: number): ClassSet {
    if (point === LOWERCASE_SHARP_S) return this.exactClassSet(SHARP_S_LITERAL);
    return { source: this.classRange(point, point, false) };
  }

  /** A range inside a class, with the other case of its ASCII letters while case is ignored for ASCII only. */
  private classRange(start: number, end: number, isRange: boolean): string {
    this.searchCodePoints ||=
      end > 0xff_ff ||
      (start <= 0xdf_ff && end >= 0xd8_00) ||
      (isRange ? foldsUnicodeCase(this.current()) : this.singleClassCharacterFolds(start));
    const range = rangeText(start, end);
    if (foldsUnicodeCase(this.current())) return range + classICaseVariants(start, end, isRange);
    const ranges = [range];
    for (const [low, high] of [
      [0x61, 0x7a],
      [0x41, 0x5a],
    ] as const) {
      const [from, to] = [Math.max(start, low), Math.min(end, high)];
      const [otherFrom, otherTo] = [this.otherCase(from), this.otherCase(to)];
      if (from <= to && otherFrom !== undefined && otherTo !== undefined) ranges.push(rangeText(otherFrom, otherTo));
    }
    return ranges.join('');
  }

  private singleClassCharacterFolds(point: number): boolean {
    // Pattern's 256-bit class handles most Latin-1 literals, but case equivalents outside Latin-1 require a predicate.
    return (point >= 256 || 'ÿµIiSsKkÅå'.includes(String.fromCodePoint(point))) && this.unicodeCasePredicate(point);
  }

  /** The character at the cursor inside a class, or the translation of an escape that stands for a set. */
  private classCharacter(incomplete = 'Unclosed character class'): number | ClassSet {
    const point = this.pattern.codePointAt(this.index);
    if (point === undefined) this.fail(incomplete);
    if (point !== 0x5c) {
      this.index += String.fromCodePoint(point).length;
      return point;
    }
    this.index++;
    const char = this.pattern[this.index];
    if (char === undefined) this.fail(incomplete);
    if (ESCAPED_CLASSES[char] !== undefined || char === 'p' || char === 'P') return this.classEscape();
    this.index++;
    return this.escapedCharacter(char);
  }
}

function joinClassSets(unions: ClassSet[][], isNegated: boolean): ClassSet {
  if (!unions.some((items) => items.some(({ isAtom }) => isAtom))) {
    const parts = unions.map((items) => items.map(({ source }) => source).join(''));
    const body = parts.length === 1 ? parts[0] : parts.map((part) => `[${part}]`).join('&&');
    return { source: `[${isNegated ? '^' : ''}${body}]` };
  }
  const [first = '', ...rest] = unions.map(classUnionAtom);
  const match = rest.length === 0 ? first : `(?:${rest.map((part) => `(?=${part})`).join('')}${first})`;
  return { source: isNegated ? String.raw`(?:(?!${match})[\s\S])` : match, isAtom: true };
}

function classUnionAtom(items: ClassSet[]): string {
  const ordinary: string[] = [];
  const atoms: string[] = [];
  for (const { source, isAtom } of items) (isAtom ? atoms : ordinary).push(source);
  if (ordinary.length > 0) atoms.push(`[${ordinary.join('')}]`);
  if (atoms.length === 1) return atoms[0] as string;
  return String.raw`(?:(?=${atoms.join('|')})[\s\S])`;
}

function asciiFoldedRange(start: number, end: number): string {
  const ranges = [rangeText(start, end)];
  for (const [first, delta] of [
    [0x41, 32],
    [0x61, -32],
  ] as const) {
    const low = Math.max(start, first);
    const high = Math.min(end, first + 25);
    if (low <= high) ranges.push(rangeText(low + delta, high + delta));
  }
  // JVM ranges test the input, its uppercase, and its lowercased uppercase in that order.
  for (const [point, upper, lower] of [
    [0x1_30, 0x1_30, 0x69],
    [0x1_31, 0x49, 0x69],
    [0x1_7f, 0x53, 0x73],
    [0x21_2a, 0x21_2a, 0x6b],
  ] as const) {
    if ((upper >= start && upper <= end) || (lower >= start && lower <= end)) ranges.push(literal(point));
  }
  return ranges.join('');
}

function classICaseVariants(start: number, end: number, isRange: boolean): string {
  if (!isRange) return JVM_I_CASE_VARIANTS.includes(start) ? JVM_I_CASE_VARIANTS.map(literal).join('') : '';
  const inRange = (point: number): boolean => point >= start && point <= end;
  return JVM_I_CASE_VARIANTS.filter(
    (point) => !inRange(point) && (inRange(point === 0x1_30 ? 0x1_30 : 0x49) || inRange(0x69))
  )
    .map(literal)
    .join('');
}

/** Java expands quoted text before parsing, including when the literal is part of a range. */
function expandQuotedLiterals(pattern: string): string {
  if (!pattern.includes(String.raw`\Q`)) return pattern;
  return pattern.replaceAll(/\\(?:Q(.*?)(?:\\E|(?![\s\S]))|.)/gsu, (escape: string, quoted: string | undefined) => {
    if (quoted === undefined) return escape;
    // An initial digit must not extend a numeric escape immediately before the quote.
    return quoted
      .replaceAll(/[[\u0000-\u007F]&&[^a-zA-Z0-9]]/gv, String.raw`\$&`)
      .replace(/^([0-9])/, String.raw`\x3$1`);
  });
}

function rangeText(from: number, to: number): string {
  return from === to ? literal(from) : `${literal(from)}-${literal(to)}`;
}

/** A character as `v`-mode syntax matches it literally, in or out of a class. */
function literal(point: number): string {
  return /^[a-zA-Z0-9 ]$/u.test(String.fromCodePoint(point))
    ? String.fromCodePoint(point)
    : `\\u{${point.toString(16)}}`;
}

function lastSurrogateOffset(pattern: string): number {
  for (let offset = pattern.length - 1; offset >= 0; offset--) {
    const unit = pattern[offset];
    if (unit >= '\uD800' && unit <= '\uDFFF') return offset;
  }
  return -1;
}
