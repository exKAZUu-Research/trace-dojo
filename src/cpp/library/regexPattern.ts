import { byteAt } from '../bytes';
import { CppRuntimeError, unsupportedMessage } from '../errors';

/** The values of `std::regex_constants::error_type` that `std::regex` reports for a pattern. */
export const REGEX_ERROR = {
  characterClass: 2,
  escape: 3,
  backreference: 4,
  bracket: 5,
  parenthesis: 6,
  brace: 7,
  repeatRange: 8,
  range: 9,
  repeat: 11,
  unconsumed: 17,
} as const;

export class RegexPatternError extends Error {
  constructor(readonly code: number) {
    super(`regex error ${code}`);
  }
}

/** The bytes of the character classes in the "C" locale, as the contents of a JavaScript character class. */
const CLASSES: Record<string, string> = {
  alnum: 'A-Za-z0-9',
  alpha: 'A-Za-z',
  blank: String.raw` \t`,
  cntrl: String.raw`\x00-\x1f\x7f`,
  digit: '0-9',
  graph: '!-~',
  lower: 'a-z',
  print: ' -~',
  punct: String.raw`!-\/:-@\[-\x60\{-~`,
  space: String.raw`\t-\r `,
  upper: 'A-Z',
  xdigit: 'A-Fa-f0-9',
  d: '0-9',
  s: String.raw`\t-\r `,
  w: String.raw`\w`,
  D: String.raw`\D`,
  S: String.raw`\x00-\x08\x0e-\x1f!-\xff`,
  W: String.raw`\W`,
};
const CONTROL_ESCAPES: Record<string, number> = { t: 9, n: 10, v: 11, f: 12, r: 13 };
const MAX_REPEAT = 2 ** 31 - 1;

/**
 * Rewrites an ECMAScript pattern of `std::regex`, given as bytes, for JavaScript, whose syntax accepts more: what
 * libc++ rejects throws its error code. Named groups and lookbehind are among the forms it rejects.
 */
export function translatePattern(pattern: string): string {
  return new PatternTranslator(pattern).translate();
}

class PatternTranslator {
  private index = 0;
  private output = '';
  private groupCount = 0;
  private hasBackreference = false;
  /** Whether some group may take no part in a match, which a backreference to it then fails in C++ only. */
  private hasOptionalPart = false;

  constructor(private readonly pattern: string) {}

  translate(): string {
    this.disjunction();
    if (this.index < this.pattern.length) throw new RegexPatternError(REGEX_ERROR.unconsumed);
    if (this.hasBackreference && this.hasOptionalPart)
      throw new CppRuntimeError(
        'custom',
        unsupportedMessage(String.raw`一致しないことがあるグループを持つ正規表現での後方参照（\1 など）`)
      );
    return this.output;
  }

  private get next(): string {
    return this.pattern[this.index] ?? '';
  }

  private disjunction(): void {
    for (;;) {
      while (this.index < this.pattern.length && !'|)]}'.includes(this.next)) this.term();
      if (this.next !== '|') return;
      this.hasOptionalPart = true;
      this.index++;
      this.output += '|';
    }
  }

  private term(): void {
    if (this.assertion()) return;
    const start = this.next;
    if ('*+?{'.includes(start)) throw new RegexPatternError(REGEX_ERROR.repeat);
    this.index++;
    if (start === '(') this.group();
    else if (start === '[') this.bracket();
    else if (start === '.') this.output += String.raw`[^\n\r]`;
    else if (start === '\\') this.escape();
    else this.output += literal(byteAt(start, 0));
    this.quantifier(start === '(');
  }

  /** Reads an assertion, after which no quantifier may stand. */
  private assertion(): boolean {
    const written = /^(?:[$^]|\\[Bb]|\(\?[!=])/.exec(this.pattern.slice(this.index, this.index + 3))?.[0];
    if (!written) return false;
    this.index += written.length;
    this.output += written;
    if (written.startsWith('(')) this.closeGroup();
    return true;
  }

  private group(): void {
    if (this.next === '?') {
      if (this.pattern[this.index + 1] !== ':') throw new RegexPatternError(REGEX_ERROR.repeat);
      this.index += 2;
      this.output += '(?:';
    } else {
      this.groupCount++;
      this.output += '(';
    }
    this.closeGroup();
  }

  private closeGroup(): void {
    this.disjunction();
    if (this.next !== ')') throw new RegexPatternError(REGEX_ERROR.parenthesis);
    this.index++;
    this.output += ')';
  }

  private quantifier(repeatsGroup: boolean): void {
    const symbol = this.next;
    let minimum = symbol === '+' ? 1 : 0;
    if ('*+?'.includes(symbol) && symbol !== '') {
      this.index++;
      this.output += symbol;
    } else if (symbol === '{') {
      minimum = this.repeatCounts();
    } else {
      return;
    }
    if (repeatsGroup && minimum === 0) this.hasOptionalPart = true;
    if (this.next === '?') {
      this.index++;
      this.output += '?';
    }
    if ('*+?{'.includes(this.next) && this.next !== '') throw new RegexPatternError(REGEX_ERROR.repeat);
  }

  /** Reads `{2}`, `{2,}`, or `{2,3}`, giving the least count. */
  private repeatCounts(): number {
    const [, low, comma, high] = /^\{(\d+)(,?)(\d*)/.exec(this.pattern.slice(this.index)) ?? [];
    if (low === undefined || Number(low) > MAX_REPEAT || Number(high) > MAX_REPEAT)
      throw new RegexPatternError(REGEX_ERROR.repeatRange);
    this.index += 1 + low.length + comma.length + high.length;
    if (this.next !== '}') throw new RegexPatternError(REGEX_ERROR.brace);
    if (high !== '' && Number(high) < Number(low)) throw new RegexPatternError(REGEX_ERROR.repeatRange);
    this.index++;
    this.output += `{${Number(low)}${comma}${high && Number(high)}}`;
    return Number(low);
  }

  private escape(): void {
    const char = this.next;
    if (/[1-9]/.test(char)) {
      const digits = (/^\d+/.exec(this.pattern.slice(this.index)) as RegExpExecArray)[0];
      if (Number(digits) > this.groupCount) throw new RegexPatternError(REGEX_ERROR.backreference);
      this.index += digits.length;
      this.hasBackreference = true;
      this.output += `(?:\\${digits})`;
    } else if (/[DSWdsw]/.test(char)) {
      this.index++;
      this.output += `[${CLASSES[char]}]`;
    } else {
      this.output += literal(this.characterEscape());
    }
  }

  /** The byte that a backslash already read and the characters after it stand for. */
  private characterEscape(): number {
    const char = this.next;
    this.index++;
    if (char === '0') return 0;
    if (Object.hasOwn(CONTROL_ESCAPES, char)) return CONTROL_ESCAPES[char];
    if (char === 'c' && /[A-Za-z]/.test(this.next)) return byteAt(this.pattern, this.index++) % 32;
    if (char === 'x' || char === 'u') {
      const digits = char === 'x' ? 2 : 4;
      const written = this.pattern.slice(this.index, this.index + digits);
      if (new RegExp(String.raw`^[\dA-Fa-f]{${digits}}$`).test(written)) {
        this.index += digits;
        return Number.parseInt(written, 16) & 0xff;
      }
    }
    if (char === '' || /[\dA-Za-z]/.test(char)) throw new RegexPatternError(REGEX_ERROR.escape);
    return byteAt(char, 0);
  }

  private bracket(): void {
    this.output += '[';
    if (this.next === '^') {
      this.index++;
      this.output += '^';
    }
    while (this.next !== ']') {
      const low = this.bracketItem();
      if (this.next !== '-' || this.pattern[this.index + 1] === ']') {
        this.output += typeof low === 'number' ? literal(low) : low;
        continue;
      }
      this.index++;
      const high = this.bracketItem();
      if (typeof low !== 'number' || typeof high !== 'number' || low > high)
        throw new RegexPatternError(REGEX_ERROR.range);
      this.output += `${literal(low)}-${literal(high)}`;
    }
    this.index++;
    this.output += ']';
  }

  /** One member of a bracket expression: a byte, or a class as the contents of a JavaScript character class. */
  private bracketItem(): number | string {
    const char = this.next;
    if (char === '') throw new RegexPatternError(REGEX_ERROR.bracket);
    this.index++;
    if (char === '[' && [':', '.', '='].includes(this.next)) return this.namedItem(this.next);
    if (char !== '\\') return byteAt(char, 0);
    if (this.next === 'b') {
      this.index++;
      return 8;
    }
    if (/[DSWdsw]/.test(this.next)) return CLASSES[this.pattern[this.index++]];
    return this.characterEscape();
  }

  private namedItem(mark: string): number | string {
    const end = this.pattern.indexOf(`${mark}]`, this.index + 1);
    if (end === -1) throw new RegexPatternError(REGEX_ERROR.bracket);
    const name = this.pattern.slice(this.index + 1, end);
    this.index = end + 2;
    if (mark !== ':') {
      if (name.length === 1) return byteAt(name, 0);
      throw new CppRuntimeError('custom', unsupportedMessage(`正規表現の [${mark}${name}${mark}]`));
    }
    const members = Object.hasOwn(CLASSES, name.toLowerCase()) ? CLASSES[name.toLowerCase()] : undefined;
    if (!members) throw new RegexPatternError(REGEX_ERROR.characterClass);
    return members;
  }
}

/** A byte as a pattern matches it, inside a character class or outside. */
function literal(byte: number): string {
  const char = String.fromCodePoint(byte);
  return /[\dA-Z_a-z]/.test(char) ? char : `\\x${byte.toString(16).padStart(2, '0')}`;
}
