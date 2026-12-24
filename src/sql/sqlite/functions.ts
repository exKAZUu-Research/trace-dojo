// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { SqlRuntimeError } from '../errors';
import {
  type AggregateFunction,
  type FunctionContext,
  type ScalarFunction,
  type SqlFunctions,
  standardFunctions,
} from '../functions';
import { compareNonNull, finiteFloat, type SqlNumber, type SqlValue, toFloat } from '../values';
import { sqliteDateFunctions } from './dates';
import { sqlitePrintf } from './printf';
import { numberOf, numberOfText, numberPrefixOfText, sqliteInteger, sqliteText, storageClass } from './values';

/**
 * SQLite's `max(x, y, ...)` and `min(x, y, ...)`, which differ from the aggregates of one argument; the conversion
 * gives a call with two or more arguments these names, which no SQL can write.
 */
export const SCALAR_MAX = 'MAX(scalar)';
export const SCALAR_MIN = 'MIN(scalar)';

const FUNCTIONS_SQLITE_LACKS = new Set(['CHAR_LENGTH', 'CHARACTER_LENGTH', 'LOCALTIMESTAMP']);

/** The standard functions as SQLite computes them, with SQLite's own functions. */
export const sqliteFunctions: SqlFunctions = {
  ...Object.fromEntries(Object.entries(standardFunctions).filter(([name]) => !FUNCTIONS_SQLITE_LACKS.has(name))),
  ...sqliteDateFunctions,
  ABS: strict(1, 1, ([value]) => {
    const number = numberOf(value);
    return typeof number === 'bigint' ? (number < 0n ? -number : number) : Math.abs(toFloat(number));
  }),
  // SQLite's math functions compute in floating point.
  MOD: math(2, ([left, right]) => (toFloat(right) === 0 ? null : realResult(toFloat(left) % toFloat(right)))),
  TRUNC: math(1, ([value]) => (typeof value === 'bigint' ? value : Math.trunc(toFloat(value)))),
  CEIL: math(1, ([value]) => (typeof value === 'bigint' ? value : Math.ceil(toFloat(value)))),
  CEILING: math(1, ([value]) => (typeof value === 'bigint' ? value : Math.ceil(toFloat(value)))),
  FLOOR: math(1, ([value]) => (typeof value === 'bigint' ? value : Math.floor(toFloat(value)))),
  SIGN: math(1, ([value]) => BigInt(Math.sign(toFloat(value)))),
  POWER: math(2, ([base, exponent]) => realResult(toFloat(base) ** toFloat(exponent))),
  SQRT: math(1, ([value]) => realResult(Math.sqrt(toFloat(value)))),
  EXP: math(1, ([value]) => realResult(Math.exp(toFloat(value)))),
  LN: math(1, ([value]) => (toFloat(value) > 0 ? realResult(Math.log(toFloat(value))) : null)),
  ROUND: strict(1, 2, ([value, places]) => roundReal(toFloat(numberOf(value)), places ?? 0n)),
  // SQLite folds the case of ASCII letters only.
  UPPER: strict(1, 1, ([value]) => sqliteText(value).replaceAll(/[a-z]+/g, (letters) => letters.toUpperCase())),
  LOWER: strict(1, 1, ([value]) => sqliteText(value).replaceAll(/[A-Z]+/g, (letters) => letters.toLowerCase())),
  LENGTH: strict(1, 1, ([value]) => BigInt([...sqliteText(value)].length)),
  SUBSTR: strict(2, 3, ([value, start, length]) => substring(sqliteText(value), start, length)),
  SUBSTRING: strict(2, 3, ([value, start, length]) => substring(sqliteText(value), start, length)),
  INSTR: strict(2, 2, ([value, search]) => {
    const text = sqliteText(value);
    const index = text.indexOf(sqliteText(search));
    if (index === -1) return 0n;
    const before: string = text.slice(0, index);
    return BigInt([...before].length + 1);
  }),
  TYPEOF: lazy(1, 1, ([value]) => storageClass(value?.() ?? null)),
  IFNULL: lazy(2, 2, ([value, fallback]) => value?.() ?? fallback?.() ?? null),
  IIF: lazy(3, 3, ([condition, then, otherwise]) => (isTrue(condition?.() ?? null) ? then : otherwise)?.() ?? null),
  IF: lazy(3, 3, ([condition, then, otherwise]) => (isTrue(condition?.() ?? null) ? then : otherwise)?.() ?? null),
  CONCAT_WS: lazy(1, Number.POSITIVE_INFINITY, ([separator, ...values]) => {
    const glue = separator?.() ?? null;
    if (glue === null) return null;
    return values
      .map((value) => value())
      .filter((value) => value !== null)
      .map((value) => sqliteText(value))
      .join(sqliteText(glue));
  }),
  PRINTF: printfFunction(),
  FORMAT: printfFunction(),
  CHAR: lazy(0, Number.POSITIVE_INFINITY, (codes) =>
    codes
      .map((code) => code())
      .map((code) => (code === null ? '' : characterOf(sqliteInteger(code))))
      .join('')
  ),
  UNICODE: strict(1, 1, ([value]) => {
    const code = sqliteText(value).codePointAt(0);
    return code === undefined ? null : BigInt(code);
  }),
  HEX: strict(1, 1, ([value]) =>
    [...new TextEncoder().encode(sqliteText(value))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  ),
  [SCALAR_MAX]: scalarExtremum(1),
  [SCALAR_MIN]: scalarExtremum(-1),
  SUM: aggregate(1, 1, () => {
    let integerTotal = 0n;
    let realTotal = 0;
    let count = 0;
    let real = false;
    let overflow = false;
    return {
      add: ([value]) => {
        const term = sumTerm(value ?? 0n);
        count++;
        if (typeof term === 'bigint') {
          integerTotal += term;
          overflow ||= BigInt.asIntN(64, integerTotal) !== integerTotal;
        } else {
          real = true;
          realTotal += term;
        }
      },
      result: () => {
        if (count === 0) return null;
        if (real) return realTotal + Number(integerTotal);
        if (overflow) throw new SqlRuntimeError('SUM の合計が、64 ビットの整数に収まりません。');
        return integerTotal;
      },
    };
  }),
  AVG: aggregate(1, 1, () => {
    let total = 0;
    let count = 0;
    return {
      add: ([value]) => {
        total += toFloat(numberOf(value ?? 0n));
        count++;
      },
      result: () => (count === 0 ? null : total / count),
    };
  }),
  TOTAL: aggregate(1, 1, () => {
    let total = 0;
    return {
      add: ([value]) => {
        total += toFloat(numberOf(value ?? 0n));
      },
      result: () => total,
    };
  }),
  GLOB: strict(2, 2, ([pattern, value]) =>
    globMatch([...sqliteText(pattern)], [...sqliteText(value)]) === true ? 1n : 0n
  ),
  GROUP_CONCAT: groupConcat(1),
  STRING_AGG: groupConcat(2),
};

function strict(
  minArguments: number,
  maxArguments: number,
  call: (args: Exclude<SqlValue, null>[], context: FunctionContext) => SqlValue
): ScalarFunction {
  return {
    kind: 'scalar',
    minArguments,
    maxArguments,
    call: (thunks, context) => {
      const args = thunks.map((thunk) => thunk());
      return args.every((arg) => arg !== null) ? call(args as Exclude<SqlValue, null>[], context) : null;
    },
  };
}

/** One of SQLite's math functions, which give NULL unless every argument is a number or text that is wholly one. */
function math(arity: number, call: (args: SqlNumber[]) => SqlValue): ScalarFunction {
  return strict(arity, arity, (args) => {
    const numbers = args.map((value) => (typeof value === 'string' ? numberOfText(value) : numberOf(value)));
    return numbers.every((number) => number !== undefined) ? call(numbers as SqlNumber[]) : null;
  });
}

/** A floating-point result, which SQLite gives as NULL when it is not a number. */
function realResult(value: number): SqlValue {
  return Number.isNaN(value) ? null : finiteFloat(value);
}

function lazy(
  minArguments: number,
  maxArguments: number,
  call: (args: readonly (() => SqlValue)[]) => SqlValue
): ScalarFunction {
  return { kind: 'scalar', minArguments, maxArguments, lazy: true, call };
}

function aggregate(minArguments: number, maxArguments: number, start: AggregateFunction['start']): AggregateFunction {
  return { kind: 'aggregate', minArguments, maxArguments, start };
}

/** The largest or smallest argument, the first of equal ones, or null when an argument is null. */
function scalarExtremum(sign: 1 | -1): ScalarFunction {
  return {
    ...strict(2, Number.POSITIVE_INFINITY, ([first, ...rest], context) => {
      let best = first ?? null;
      for (const value of rest) if (best === null || sign * compareNonNull(value, best, context) > 0) best = value;
      return best;
    }),
    resultKind: 'arguments',
  };
}

/** A term of `SUM`: integers and text that is all an integer add as integers, and anything else as a real. */
function sumTerm(value: Exclude<SqlValue, null>): bigint | number {
  const number =
    typeof value === 'string' ? (numberOfText(value) ?? toFloat(numberPrefixOfText(value))) : numberOf(value);
  return typeof number === 'bigint' ? number : toFloat(number);
}

/** The character of a code point, or U+FFFD for a number that is not one, as SQLite's `char` gives it. */
function characterOf(code: bigint): string {
  return code >= 0n && code <= 0x10_ff_ffn ? String.fromCodePoint(Number(code)) : '\uFFFD';
}

function printfFunction(): ScalarFunction {
  return lazy(0, Number.POSITIVE_INFINITY, ([format, ...args]) => {
    const text = format?.() ?? null;
    if (text === null) return null;
    const result = sqlitePrintf(
      sqliteText(text),
      args.map((arg) => arg())
    );
    return result === '' ? null : result;
  });
}

/** `GROUP_CONCAT(x [, separator])` and `STRING_AGG(x, separator)`, which join the values that are not null. */
function groupConcat(minArguments: number): AggregateFunction {
  return aggregate(minArguments, 2, () => {
    let result: string | null = null;
    return {
      add: ([value, separator]) => {
        // The shared aggregate input already skips a row with a null argument, separator included.
        if (value === null || value === undefined || separator === null) return;
        const text = sqliteText(value);
        const glue = separator === undefined ? ',' : sqliteText(separator);
        result = result === null ? text : result + glue + text;
      },
      result: () => result,
    };
  });
}

function isTrue(value: SqlValue): boolean {
  return value !== null && toFloat(numberOf(value)) !== 0;
}

/** Rounds half away from zero to the given places after the point; SQLite treats negative places as zero. */
function roundReal(value: number, placesValue: Exclude<SqlValue, null>): number {
  const places = Math.min(Math.max(Number(numberOf(placesValue)), 0), 30);
  if (places === 0) return value < 0 ? -Math.round(-value) : Math.round(value);
  if (Math.abs(value) >= 2 ** 52) return value;
  // SQLite rounds the binary value, so `ROUND(2.675, 2)` is `2.67`, as `toFixed` does.
  return Number(value.toFixed(places));
}

/**
 * SQLite's `substr`: a start of 0 counts from before the text, a negative start counts from its end, a negative length
 * takes the characters before the start, and no length takes the rest of the text.
 */
function substring(text: string, startValue: Exclude<SqlValue, null>, lengthValue?: Exclude<SqlValue, null>): string {
  const characters = [...text];
  let start = substringArgument(startValue);
  if (lengthValue === undefined) {
    const from = start > 0 ? start - 1 : start < 0 ? Math.max(start + characters.length, 0) : 0;
    return characters.slice(from).join('');
  }
  let length = substringArgument(lengthValue);
  const backwards = length < 0;
  if (backwards) length = -length;
  if (start < 0) {
    start += characters.length;
    if (start < 0) {
      length = Math.max(length + start, 0);
      start = 0;
    }
  } else if (start > 0) start--;
  else if (length > 0) length--;
  if (backwards) {
    start -= length;
    if (start < 0) {
      length += start;
      start = 0;
    }
  }
  return characters.slice(start, start + length).join('');
}

function substringArgument(value: Exclude<SqlValue, null>): number {
  const number = Number(numberOf(value));
  if (!Number.isFinite(number)) throw new SqlRuntimeError('substr の位置と長さには数を使ってください。');
  return Math.trunc(number);
}

/**
 * Whether text matches a pattern of `GLOB` from the given positions, by SQLite's rules: `*` and `?` match any characters
 * and one character, and `[...]` one of a set; case matters. `'abort'` tells that no later start of an earlier `*` can
 * match either, as SQLite stops there.
 */
function globMatch(pattern: readonly string[], text: readonly string[], p = 0, t = 0): boolean | 'abort' {
  while (p < pattern.length) {
    const character = pattern[p];
    if (character === '*') return globStar(pattern, text, p, t);
    if (t === text.length) return false;
    if (character === '[') {
      const next = setEnd(pattern, p + 1, text[t]);
      if (next === undefined) return false;
      p = next;
    } else if (character === '?' || character === text[t]) p++;
    else return false;
    t++;
  }
  return t === text.length;
}

/** Whether text from `t` matches the pattern from the `*` at `p`, which may take any characters. */
function globStar(pattern: readonly string[], text: readonly string[], p: number, t: number): boolean | 'abort' {
  let rest = p;
  while (pattern[rest] === '*') rest++;
  if (rest === pattern.length) return true;
  for (let start = t; start < text.length; start++) {
    const matched = globMatch(pattern, text, rest, start);
    if (matched !== false) return matched;
  }
  return 'abort';
}

/**
 * The position after the `]` of the set that starts at `start`, after its `[`, when `character` is in it, as SQLite
 * reads a set: an optional `^` inverts it, a `]` right after that is a member, and `a-z` is a range only after a member.
 */
function setEnd(pattern: readonly string[], start: number, character: string): number | undefined {
  let index = start;
  const invert = pattern[index] === '^';
  if (invert) index++;
  let seen = pattern[index] === ']' && character === ']';
  if (pattern[index] === ']') index++;
  let prior: string | undefined;
  const code = character.codePointAt(0) ?? 0;
  while (index < pattern.length && pattern[index] !== ']') {
    const member = pattern[index];
    const high = pattern[index + 1];
    if (member === '-' && prior !== undefined && high !== undefined && high !== ']') {
      seen ||= code >= (prior.codePointAt(0) ?? 0) && code <= (high.codePointAt(0) ?? 0);
      prior = undefined;
      index += 2;
    } else {
      seen ||= member === character;
      prior = member;
      index++;
    }
  }
  return index < pattern.length && seen !== invert ? index + 1 : undefined;
}
