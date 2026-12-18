// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { SqlRuntimeError, unsupported } from '../errors';
import {
  type AggregateFunction,
  type FunctionContext,
  type ScalarFunction,
  type SqlFunction,
  type SqlFunctions,
  standardFunctions,
} from '../functions';
import type { SqlType } from '../types';
import { arithmetic, compareNonNull, SqlDecimal, type SqlNumber, type SqlValue, toDecimal, toFloat } from '../values';
import {
  addDays,
  addMonths,
  datePartsOf,
  DAY_NAMES,
  formatDate,
  formatDateWith,
  formatTimestamp,
  lastDayOf,
  monthsBetween,
  parseDateWith,
  truncateDate,
} from './dates';
import { formatNumberWith, parseNumberWith } from './numberFormat';
import { nullIfEmpty, oracleDecimal, oracleNumber, oracleQuotient, oracleText } from './values';

/** The function behind `EXTRACT(field FROM value)`, named so that no query can call it by name. */
export const EXTRACT_FIELD = 'EXTRACT FROM';
/**
 * The functions behind `sequence.NEXTVAL` and `sequence.CURRVAL`, which take the sequence's key and name, named so that
 * no query can call them by name.
 */
export const NEXT_VALUE = 'SEQUENCE NEXTVAL';
export const CURRENT_VALUE = 'SEQUENCE CURRVAL';
/** The functions behind `TRIM(LEADING c FROM s)` and its kin, named so that no query can call them by name. */
export const TRIM_FROM = { BOTH: 'TRIM BOTH', LEADING: 'TRIM LEADING', TRAILING: 'TRIM TRAILING' } as const;

type Value = Exclude<SqlValue, null>;

/** A function that returns null when an argument is null. */
function strict(
  minArguments: number,
  maxArguments: number,
  call: (args: Value[], context: FunctionContext, kinds: readonly ValueKind[]) => SqlValue,
  resultKind?: ScalarFunction['resultKind']
): ScalarFunction {
  return {
    kind: 'scalar',
    minArguments,
    maxArguments,
    resultKind,
    call: (thunks, context, kinds) => {
      const args = thunks.map((thunk) => thunk());
      return args.every((arg) => arg !== null) ? call(args as Value[], context, kinds) : null;
    },
  };
}

type ValueKind = SqlType['kind'] | undefined;

/** Whether a value is a date, which the kind of type the query fixes decides, as in Oracle; dates are text here. */
function isDateKind(kind: ValueKind): boolean {
  return kind === 'date' || kind === 'timestamp';
}

function integerOf(value: Value): number {
  return Number(toDecimal(oracleNumber(value)).truncated().toFixed(0));
}

function textArgument(value: Value): string {
  return oracleText(value);
}

/** `SUBSTR`: a start of 0 counts as 1, a negative start counts from the end, and a length below 1 gives null. */
function substr(text: string, start: number, length: number | undefined): SqlValue {
  const characters = [...text];
  const from = start > 0 ? start - 1 : start === 0 ? 0 : characters.length + start;
  if (from < 0 || from >= characters.length) return null;
  if (length !== undefined && length < 1) return null;
  return characters.slice(from, length === undefined ? undefined : from + length).join('');
}

/** `INSTR`: the position of the `occurrence`th match from `position`, searching backwards from the end when negative. */
function instr(text: string, search: string, position: number, occurrence: number): bigint {
  if (occurrence < 1) throw new SqlRuntimeError('INSTR の回数は 1 以上にしてください。');
  const characters = [...text];
  const target = [...search];
  const last = characters.length - target.length;
  // The places a match may start, in the order of the search: forwards from the position, or backwards from the end.
  const starts =
    position > 0
      ? Array.from({ length: Math.max(last - position + 2, 0) }, (_, offset) => position - 1 + offset)
      : position < 0
        ? Array.from(
            { length: Math.max(Math.min(characters.length + position, last) + 1, 0) },
            (_, offset) => Math.min(characters.length + position, last) - offset
          )
        : [];
  const matches = starts.filter((start) =>
    target.every((character, offset) => characters[start + offset] === character)
  );
  const found = matches[occurrence - 1];
  return found === undefined ? 0n : BigInt(found + 1);
}

/** The longest text a function builds from a length it is given, beyond which a typo would exhaust the browser's memory. */
const MAX_TEXT_LENGTH = 10_000_000;

/** `LPAD` and `RPAD`, which cut text longer than the length. */
function pad(side: 'left' | 'right'): ScalarFunction {
  return strict(2, 3, ([value, length, filler]) => {
    const width = integerOf(length);
    if (width < 1) return null;
    const characters = [...textArgument(value)];
    if (characters.length >= width) return characters.slice(0, width).join('');
    if (width > MAX_TEXT_LENGTH) throw unsupported(`${MAX_TEXT_LENGTH.toLocaleString('en-US')} 文字を超える文字列`);
    const fill = [...(filler === undefined ? ' ' : textArgument(filler))];
    const padding = Array.from({ length: width - characters.length }, (_, index) => fill[index % fill.length]).join('');
    return side === 'left' ? padding + characters.join('') : characters.join('') + padding;
  });
}

function trim(side: 'both' | 'leading' | 'trailing', characters: string): (text: string) => string {
  const set = new Set(characters);
  return (text) => {
    const chars = [...text];
    let start = 0;
    let end = chars.length;
    if (side !== 'trailing') while (start < end && set.has(chars[start])) start++;
    if (side !== 'leading') while (end > start && set.has(chars[end - 1])) end--;
    return chars.slice(start, end).join('');
  };
}

/** `TRIM(side c FROM s)`, whose trimmed character must be one character. */
function trimFrom(side: 'both' | 'leading' | 'trailing'): ScalarFunction {
  return strict(2, 2, ([value, character]) => {
    const text = textArgument(character);
    if ([...text].length !== 1) throw new SqlRuntimeError('TRIM で取り除く文字は1文字にしてください。');
    return trim(side, text)(textArgument(value));
  });
}

/** `LTRIM(s [, set])` and `RTRIM(s [, set])`, which remove every character of the set. */
function trimSet(side: 'leading' | 'trailing'): ScalarFunction {
  return strict(1, 2, ([value, set]) => trim(side, set === undefined ? ' ' : textArgument(set))(textArgument(value)));
}

function initcap(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

/**
 * A regular-expression function whose match parameter, at `flagsIndex`, reads NULL as no flags, as Oracle does, while
 * any other null argument still gives NULL.
 */
function defaultFlags(
  maxArguments: number,
  flagsIndex: number,
  call: (args: Value[], context: FunctionContext) => SqlValue
): ScalarFunction {
  const function_ = strict(2, maxArguments, call);
  return {
    ...function_,
    call: (thunks, context, kinds) =>
      function_.call(
        thunks.map((thunk, index) => (index === flagsIndex ? () => thunk() ?? '' : thunk)),
        context,
        kinds
      ),
  };
}

/** Converts a POSIX regular expression as Oracle reads it to a JavaScript one. */
function regex(pattern: string, flags: string, global: boolean): RegExp {
  let jsFlags = 'u';
  for (const flag of flags) {
    if (flag === 'i') jsFlags += 'i';
    else if (flag === 'n') jsFlags += 's';
    else if (flag === 'm') jsFlags += 'm';
    else if (flag !== 'c') throw new SqlRuntimeError(`正規表現の指定「${flag}」は、この採点環境では使えません。`);
  }
  const unique = [...new Set(jsFlags + (global ? 'g' : ''))].join('');
  try {
    return new RegExp(javaScriptPattern(pattern), unique);
  } catch {
    throw new SqlRuntimeError(`正規表現「${pattern}」は、この採点環境では使えません。`);
  }
}

/** The members of POSIX character classes, as Oracle matches them in Unicode text (`[:digit:]` matches `１`). */
const POSIX_CLASSES: Readonly<Record<string, string>> = {
  alpha: String.raw`\p{L}`,
  digit: String.raw`\p{Nd}`,
  alnum: String.raw`\p{L}\p{Nd}`,
  upper: String.raw`\p{Lu}`,
  lower: String.raw`\p{Ll}`,
  space: String.raw`\s`,
  blank: String.raw`\p{Zs}\t`,
  punct: String.raw`\p{P}\p{S}`,
  cntrl: String.raw`\p{Cc}`,
  xdigit: '0-9A-Fa-f',
};

/**
 * Rewrites the bracket expressions of a POSIX pattern for JavaScript, where a backslash in brackets escapes and a `]`
 * first in them ends them; other syntax means the same in both.
 */
function javaScriptPattern(pattern: string): string {
  let result = '';
  let index = 0;
  while (index < pattern.length) {
    const character = pattern[index];
    if (character === '\\') {
      result += pattern.slice(index, index + 2);
      index += 2;
    } else if (character === '[') {
      const bracket = bracketExpression(pattern, index + 1);
      result += bracket.text;
      index = bracket.end;
    } else {
      result += character;
      index++;
    }
  }
  return result;
}

function bracketExpression(pattern: string, start: number): { text: string; end: number } {
  let index = start;
  let text = '[';
  if (pattern[index] === '^') {
    text += '^';
    index++;
  }
  for (let first = true; index < pattern.length; first = false) {
    if (pattern[index] === ']' && !first) return { text: `${text}]`, end: index + 1 };
    const member = bracketMember(pattern.slice(index));
    text += member.text;
    index += member.length;
  }
  throw new Error('unterminated bracket expression');
}

/** The member of a bracket expression at the start of `rest`: a POSIX class or one character, escaped for JavaScript. */
function bracketMember(rest: string): { text: string; length: number } {
  const posix = /^\[([:=.])(.*?)\1\]/.exec(rest);
  if (!posix) return { text: /[\\\][]/.test(rest[0]) ? `\\${rest[0]}` : rest[0], length: 1 };
  const members = posix[1] === ':' ? POSIX_CLASSES[posix[2]] : undefined;
  if (members === undefined) throw new Error(`unsupported bracket item ${posix[0]}`);
  return { text: members, length: posix[0].length };
}

function matchesFrom(text: string, pattern: RegExp, position: number): RegExpExecArray[] {
  const characters = [...text];
  // Searching the whole text from the position keeps `^` at the start of the text, as in Oracle.
  pattern.lastIndex = characters.slice(0, Math.max(position - 1, 0)).join('').length;
  return [...text.matchAll(pattern)];
}

/** `REGEXP_SUBSTR(s, pattern [, position [, occurrence [, flags [, group]]]])`. */
const regexpSubstr: ScalarFunction = defaultFlags(6, 4, ([value, pattern, position, occurrence, flags, group]) => {
  const text = textArgument(value);
  const matches = matchesFrom(
    text,
    regex(textArgument(pattern), flags === undefined ? '' : textArgument(flags), true),
    position === undefined ? 1 : integerOf(position)
  );
  const match = matches[(occurrence === undefined ? 1 : integerOf(occurrence)) - 1];
  if (!match) return null;
  return nullIfEmpty(match[group === undefined ? 0 : integerOf(group)] ?? null);
});

/**
 * `REGEXP_REPLACE(s, pattern [, replacement [, position [, occurrence [, flags]]]])`; `\1` names a group. A null pattern
 * leaves the text as it is, and a null replacement (as `''` is) removes what matches.
 */
const regexpReplace: ScalarFunction = {
  kind: 'scalar',
  minArguments: 2,
  maxArguments: 6,
  call: (thunks) => {
    const [value, pattern, replacement, position, occurrence, flags] = thunks.map((thunk) => thunk() ?? undefined);
    if (value === undefined) return null;
    const text = textArgument(value);
    if (pattern === undefined) return text;
    const which = occurrence === undefined ? 0 : integerOf(occurrence);
    const start = position === undefined ? 1 : integerOf(position);
    const expression = regex(textArgument(pattern), flags === undefined ? '' : textArgument(flags), true);
    const replacing = replacement === undefined ? '' : textArgument(replacement);
    let result = '';
    let last = 0;
    for (const [index, match] of matchesFrom(text, expression, start).entries()) {
      if (which !== 0 && index + 1 !== which) continue;
      result +=
        text.slice(last, match.index) +
        replacing.replaceAll(/\\(\d)/g, (_, group: string) => match[Number(group)] ?? '');
      last = match.index + match[0].length;
    }
    return result + text.slice(last);
  },
};

const regexpLike: ScalarFunction = defaultFlags(3, 2, ([value, pattern, flags]) =>
  regex(textArgument(pattern), flags === undefined ? '' : textArgument(flags), false).test(textArgument(value))
);

const regexpCount: ScalarFunction = defaultFlags(4, 3, ([value, pattern, position, flags]) =>
  BigInt(
    matchesFrom(
      textArgument(value),
      regex(textArgument(pattern), flags === undefined ? '' : textArgument(flags), true),
      position === undefined ? 1 : integerOf(position)
    ).length
  )
);

/** `DECODE(x, s1, r1, ..., default)`, which finds a search value equal to `x`, counting null as equal to null. */
const decode: ScalarFunction = {
  kind: 'scalar',
  minArguments: 3,
  maxArguments: Number.POSITIVE_INFINITY,
  lazy: true,
  // Oracle converts the result to the type of the first result.
  resultKind: () => [2],
  call: (args, context, kinds) => {
    const result = decodeResult(args, context)?.() ?? null;
    return result === null ? null : convertTo(result, kinds[2]);
  },
};

/** The argument of `DECODE` whose search value equals the subject, or else the default. */
function decodeResult(args: readonly (() => SqlValue)[], context: FunctionContext): (() => SqlValue) | undefined {
  const subject = args[0]();
  for (let index = 1; index + 1 < args.length; index += 2) {
    const search = args[index]();
    const equal =
      subject === null || search === null ? subject === search : compareNonNull(subject, search, context) === 0;
    if (equal) return args[index + 1];
  }
  return args.length % 2 === 0 ? args.at(-1) : undefined;
}

/** `TO_CHAR(value [, format])`. */
const toChar: ScalarFunction = strict(1, 2, ([value, format], _context, [kind]) => {
  if (format === undefined) return oracleText(value);
  const model = textArgument(format);
  if (isDateKind(kind)) return formatDateWith(datePartsOf(value), model);
  if (typeof value === 'boolean') throw new SqlRuntimeError('TO_CHAR に書式を付けられない値です。');
  return formatNumberWith(oracleNumber(value), model);
});

const toDate: ScalarFunction = strict(
  1,
  2,
  ([value, format], context) => {
    if (format === undefined) return formatDate(datePartsOf(textArgument(value)));
    return parseDateWith(textArgument(value), textArgument(format), datePartsOf(context.now));
  },
  'date'
);

const toNumber: ScalarFunction = strict(1, 2, ([value, format]) =>
  format === undefined ? oracleNumber(value) : parseNumberWith(textArgument(value), textArgument(format))
);

/** `TRUNC` and `ROUND`, of a number to a number of places, or of a date to a unit (the day by default). */
function truncOrRound(round: boolean): ScalarFunction {
  return strict(
    1,
    2,
    ([value, unit], _context, [kind]) => {
      if (isDateKind(kind)) {
        return truncateDate(datePartsOf(value), unit === undefined ? 'DD' : textArgument(unit), round);
      }
      const number = oracleNumber(value);
      const places = unit === undefined ? 0 : integerOf(unit);
      const mode = round ? SqlDecimal.ROUND_HALF_UP : SqlDecimal.ROUND_DOWN;
      const unitSize = new SqlDecimal(10).pow(-places);
      const result = toDecimal(number).dividedBy(unitSize).toDecimalPlaces(0, mode).times(unitSize);
      if (typeof number === 'number') return result.toNumber();
      return typeof number === 'bigint' || places <= 0 ? BigInt(result.toFixed(0)) : result;
    },
    'argument'
  );
}

/** `POWER`, exact when the exponent is a whole number. */
const power: ScalarFunction = strict(2, 2, ([base, exponent]) => {
  const left = oracleNumber(base);
  const right = oracleNumber(exponent);
  if (typeof left !== 'number' && typeof right !== 'number' && toDecimal(right).isInteger()) {
    const result = toDecimal(left).pow(toDecimal(right));
    return result.isInteger() ? BigInt(result.toFixed(0)) : result;
  }
  const result = toFloat(left) ** toFloat(right);
  if (Number.isNaN(result)) throw new SqlRuntimeError('POWER の引数が範囲の外です。');
  return typeof left === 'number' || typeof right === 'number' ? result : new SqlDecimal(result);
});

/** `LOG(base, value)`, in decimals for exact numbers so that `LOG(10, 1000)` is 3, as Oracle's NUMBER gives. */
const logarithm: ScalarFunction = strict(2, 2, ([base, value]) => {
  const [left, right] = [oracleNumber(base), oracleNumber(value)];
  if (typeof left === 'number' || typeof right === 'number') return Math.log(toFloat(right)) / Math.log(toFloat(left));
  const result = toDecimal(right).log(toDecimal(left));
  if (!result.isFinite()) throw new SqlRuntimeError('LOG の引数が範囲の外です。');
  return result.isInteger() ? BigInt(result.toFixed(0)) : oracleDecimal(result);
});

const sqrt: ScalarFunction = strict(1, 1, ([value]) => {
  const number = oracleNumber(value);
  if (toDecimal(number).isNegative()) throw new SqlRuntimeError('SQRT の引数が負の数です。');
  if (typeof number === 'number') return Math.sqrt(number);
  const result = toDecimal(number).sqrt();
  return result.isInteger() ? BigInt(result.toFixed(0)) : result;
});

function extremum(sign: 1 | -1): ScalarFunction {
  return {
    kind: 'scalar',
    minArguments: 1,
    maxArguments: Number.POSITIVE_INFINITY,
    resultKind: 'argument',
    // Oracle converts every argument to the type of the first before comparing them.
    call: (args, context, [kind]) => {
      let best: SqlValue = null;
      for (const arg of args) {
        const raw = arg();
        if (raw === null) return null;
        const value = convertTo(raw, kind);
        if (best === null || sign * compareNonNull(value, best, context) > 0) best = value;
      }
      return best;
    },
  };
}

/** `AVG`, which divides as Oracle's NUMBER does. */
const avg: AggregateFunction = {
  kind: 'aggregate',
  minArguments: 1,
  maxArguments: 1,
  start: (context) => {
    let total: SqlNumber | undefined;
    let count = 0n;
    return {
      add: ([value]) => {
        if (value === null) return;
        const number = oracleNumber(value);
        total = total === undefined ? number : arithmetic('+', total, number, context.integerDivision);
        count++;
      },
      result: () => (total === undefined ? null : oracleQuotient(toDecimal(total), new SqlDecimal(count.toString()))),
    };
  },
};

/** `LISTAGG(x [, separator])`, which concatenates its rows in the order `WITHIN GROUP` gives. */
const listagg: AggregateFunction = {
  kind: 'aggregate',
  minArguments: 1,
  maxArguments: 2,
  start: () => {
    const parts: string[] = [];
    let separator = '';
    return {
      add: ([value, delimiter]) => {
        if (value === null) return;
        if (delimiter !== undefined && delimiter !== null) separator = oracleText(delimiter);
        parts.push(oracleText(value));
      },
      result: () => (parts.length === 0 ? null : nullIfEmpty(parts.join(separator))),
    };
  },
};

function dateFunction(
  minArguments: number,
  maxArguments: number,
  call: (args: Value[], context: FunctionContext) => SqlValue
): ScalarFunction {
  return strict(minArguments, maxArguments, call, 'date');
}

const EXTRACT_FIELDS: Readonly<Record<string, (value: Value) => number>> = {
  YEAR: (value) => datePartsOf(value).year,
  MONTH: (value) => datePartsOf(value).month,
  DAY: (value) => datePartsOf(value).day,
  HOUR: (value) => datePartsOf(value).hour,
  MINUTE: (value) => datePartsOf(value).minute,
  SECOND: (value) => datePartsOf(value).second,
};

/** Converts a value as Oracle converts it implicitly to a type of `kind`, keeping it when no kind is known. */
export function convertTo(value: Value, kind: ValueKind): Value {
  if (kind === 'integer' || kind === 'decimal' || kind === 'float') return oracleNumber(value);
  if (kind === 'text') return oracleText(value);
  if (kind !== 'date' && kind !== 'timestamp') return value;
  return (kind === 'date' ? formatDate : formatTimestamp)(datePartsOf(oracleText(value)));
}

/** Oracle's functions, which return null where Oracle's would return an empty string. */
const ORACLE_FUNCTIONS: Readonly<Record<string, SqlFunction>> = {
  ...Object.fromEntries(
    Object.entries(standardFunctions).filter(
      // Oracle has no CEILING, CHAR_LENGTH, SUBSTRING or CURRENT_TIME.
      ([name]) => !['CEILING', 'CHAR_LENGTH', 'CHARACTER_LENGTH', 'SUBSTRING', 'CURRENT_TIME'].includes(name)
    )
  ),
  NVL: {
    kind: 'scalar',
    minArguments: 2,
    maxArguments: 2,
    resultKind: 'argument',
    // Oracle evaluates both arguments and converts the second to the type of the first.
    call: ([value, otherwise], _context, [kind]) => {
      const first = value();
      const second = otherwise();
      const converted = second === null ? null : convertTo(second, kind);
      return first ?? converted;
    },
  },
  NVL2: {
    kind: 'scalar',
    minArguments: 3,
    maxArguments: 3,
    lazy: true,
    // Oracle converts the result to the type of the second argument.
    resultKind: () => [1],
    call: ([value, ifNotNull, ifNull], _context, kinds) => {
      const result = value() === null ? ifNull() : ifNotNull();
      return result === null ? null : convertTo(result, kinds[1]);
    },
  },
  DECODE: decode,
  MOD: strict(2, 2, ([left, right], context) => {
    const divisor = oracleNumber(right);
    // Oracle's MOD gives the dividend when the divisor is zero.
    if (toDecimal(divisor).isZero()) return oracleNumber(left);
    return arithmetic('%', oracleNumber(left), divisor, context.integerDivision);
  }),
  ROUND: truncOrRound(true),
  TRUNC: truncOrRound(false),
  POWER: power,
  SQRT: sqrt,
  LOG: logarithm,
  GREATEST: extremum(1),
  LEAST: extremum(-1),
  CONCAT: {
    kind: 'scalar',
    minArguments: 2,
    maxArguments: Number.POSITIVE_INFINITY,
    // Oracle reads a null argument as an empty string, as `||` does.
    call: (args) =>
      args
        .map((arg) => arg())
        .map((value) => (value === null ? '' : textArgument(value)))
        .join(''),
  },
  LENGTH: strict(1, 1, ([value]) => BigInt([...textArgument(value)].length)),
  // Oracle reads a character as the number its UTF-8 bytes make, as the database's AL32UTF8 stores it.
  ASCII: strict(1, 1, ([value]) =>
    new TextEncoder().encode([...textArgument(value)][0]).reduce((number, byte) => number * 256n + BigInt(byte), 0n)
  ),
  CHR: strict(1, 1, ([value]) => {
    const bytes: number[] = [];
    for (let number = integerOf(value); number > 0; number = Math.floor(number / 256)) bytes.unshift(number % 256);
    return new TextDecoder().decode(new Uint8Array(bytes));
  }),
  UPPER: strict(1, 1, ([value]) => textArgument(value).toUpperCase()),
  LOWER: strict(1, 1, ([value]) => textArgument(value).toLowerCase()),
  INITCAP: strict(1, 1, ([value]) => initcap(textArgument(value))),
  SUBSTR: strict(2, 3, ([value, start, length]) =>
    substr(textArgument(value), integerOf(start), length === undefined ? undefined : integerOf(length))
  ),
  INSTR: strict(2, 4, ([value, search, position, occurrence]) =>
    instr(
      textArgument(value),
      textArgument(search),
      position === undefined ? 1 : integerOf(position),
      occurrence === undefined ? 1 : integerOf(occurrence)
    )
  ),
  LPAD: pad('left'),
  RPAD: pad('right'),
  TRIM: strict(1, 1, ([value]) => trim('both', ' ')(textArgument(value))),
  LTRIM: trimSet('leading'),
  RTRIM: trimSet('trailing'),
  [TRIM_FROM.BOTH]: trimFrom('both'),
  [TRIM_FROM.LEADING]: trimFrom('leading'),
  [TRIM_FROM.TRAILING]: trimFrom('trailing'),
  REPLACE: {
    kind: 'scalar',
    minArguments: 2,
    maxArguments: 3,
    call: ([value, search, replacement]) => {
      const text = value();
      if (text === null) return null;
      const from = search();
      const to = replacement?.() ?? null;
      return from === null
        ? textArgument(text)
        : textArgument(text).replaceAll(textArgument(from), to === null ? '' : textArgument(to));
    },
  },
  TRANSLATE: strict(3, 3, ([value, from, to]) => {
    const source = [...textArgument(from)];
    const target = [...textArgument(to)];
    return [...textArgument(value)]
      .map((character) => {
        const index = source.indexOf(character);
        return index === -1 ? character : (target[index] ?? '');
      })
      .join('');
  }),
  REGEXP_SUBSTR: regexpSubstr,
  REGEXP_REPLACE: regexpReplace,
  REGEXP_INSTR: strict(2, 4, ([value, pattern, position, occurrence]) => {
    const text = textArgument(value);
    const match = matchesFrom(
      text,
      regex(textArgument(pattern), '', true),
      position === undefined ? 1 : integerOf(position)
    )[(occurrence === undefined ? 1 : integerOf(occurrence)) - 1];
    return match ? BigInt(text.slice(0, match.index).length + 1) : 0n;
  }),
  REGEXP_LIKE: regexpLike,
  REGEXP_COUNT: regexpCount,
  TO_CHAR: toChar,
  TO_DATE: toDate,
  TO_NUMBER: toNumber,
  ADD_MONTHS: dateFunction(2, 2, ([value, months]) => addMonths(datePartsOf(value), integerOf(months))),
  MONTHS_BETWEEN: strict(2, 2, ([left, right]) => monthsBetween(datePartsOf(left), datePartsOf(right))),
  LAST_DAY: dateFunction(1, 1, ([value]) => lastDayOf(datePartsOf(value))),
  NEXT_DAY: dateFunction(2, 2, ([value, day]) => {
    const name = textArgument(day).trim().toUpperCase();
    const target = DAY_NAMES.findIndex((full) => full === name || full.slice(0, 3) === name);
    if (target === -1) throw new SqlRuntimeError(`「${textArgument(day)}」は曜日ではありません。`);
    const parts = datePartsOf(value);
    const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
    return addDays(parts, BigInt(((target - weekday + 6) % 7) + 1));
  }),
  [EXTRACT_FIELD]: strict(2, 2, ([field, value], _context, [, kind]) => {
    const name = textArgument(field);
    const read = EXTRACT_FIELDS[name];
    if (!read) throw new SqlRuntimeError(`EXTRACT の「${name}」は、この採点環境では使えません。`);
    // Oracle reads only a datetime, and only the date fields of a DATE (ORA-30076).
    if (kind !== undefined && !isDateKind(kind))
      throw new SqlRuntimeError('EXTRACT は日付・日時からだけ取り出せます。');
    if (kind === 'date' && !['YEAR', 'MONTH', 'DAY'].includes(name)) {
      throw new SqlRuntimeError(`DATE の値から EXTRACT で「${name}」は取り出せません。`);
    }
    return BigInt(read(value));
  }),
  SYSDATE: dateFunction(0, 0, (_args, context) => context.now),
  SYSTIMESTAMP: strict(0, 0, (_args, context) => context.now, 'timestamp'),
  CURRENT_DATE: dateFunction(0, 0, (_args, context) => context.now),
  [NEXT_VALUE]: strict(2, 2, ([key, name], context) => context.nextValue(textArgument(key), textArgument(name))),
  [CURRENT_VALUE]: strict(2, 2, ([key, name], context) => context.currentValue(textArgument(key), textArgument(name))),
  AVG: avg,
  LISTAGG: listagg,
};

/** Every scalar function of {@link ORACLE_FUNCTIONS}, returning null instead of an empty string. */
export const oracleFunctions: SqlFunctions = Object.fromEntries(
  Object.entries(ORACLE_FUNCTIONS).map(([name, definition]) => [
    name,
    definition.kind === 'scalar'
      ? { ...definition, call: (args, context, kinds) => nullIfEmpty(definition.call(args, context, kinds)) }
      : definition,
  ])
);
