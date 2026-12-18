// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { SqlRuntimeError, unsupported } from '../errors';
import {
  type Accumulator,
  type AggregateFunction,
  type FunctionContext,
  type ScalarFunction,
  type SqlFunctions,
  standardFunctions,
} from '../functions';
import { arithmetic, compareNonNull, isNumber, SqlDecimal, type SqlNumber, type SqlValue, toDecimal } from '../values';
import { postgresqlDateFunctions } from './dates';
import { divideNumeric } from './numeric';
import { CURRENT_VALUE, NEXT_VALUE } from './sequences';
import { SERIES_BOUND, SERIES_STEP } from './series';
import { codePoints, integerOf, numberOf, postgresqlText } from './values';

/**
 * The functions that return text, whose results compare only with text: a quoted literal takes the type of what it is
 * compared with, but `LEFT(zip, 3) = 100` has no operator in PostgreSQL.
 */
const TEXT_RESULTS = new Set([
  'UPPER',
  'LOWER',
  'SUBSTRING',
  'SUBSTR',
  'TRIM',
  'LTRIM',
  'RTRIM',
  'BTRIM',
  'REPLACE',
  'CONCAT',
  'CONCAT_WS',
  'LPAD',
  'RPAD',
  'LEFT',
  'RIGHT',
  'REPEAT',
  'REVERSE',
  'INITCAP',
  'SPLIT_PART',
  'TRANSLATE',
  'REGEXP_REPLACE',
  'REGEXP_SUBSTR',
  'STRING_AGG',
  'TO_CHAR',
]);

/** The standard functions as PostgreSQL computes them, with PostgreSQL's own functions. */
export const postgresqlFunctions: SqlFunctions = withTextResults({
  ...standardFunctions,
  ...postgresqlDateFunctions,
  // `round(double precision)` rounds half to even; `round(numeric, n)` rounds half away from zero.
  ROUND: strict(1, 2, ([value, places], context, kinds) => {
    if (typeof value === 'number') return places === undefined ? roundHalfEven(value) : noPlacesForFloat('round');
    return standardScalar('ROUND').call(thunks([value, places]), context, kinds);
  }),
  TRUNC: strict(1, 2, ([value, places]) => {
    if (typeof value === 'number' && places !== undefined) noPlacesForFloat('trunc');
    const number = numberOf(value);
    if (typeof number === 'bigint' && places === undefined) return number;
    const digits = places === undefined ? 0 : integerOf(places);
    const decimal = toDecimal(number);
    const truncated =
      digits >= 0
        ? decimal.toDecimalPlaces(digits, SqlDecimal.ROUND_DOWN)
        : decimal.dividedBy(new SqlDecimal(10).pow(-digits)).truncated().times(new SqlDecimal(10).pow(-digits));
    return typeof number === 'number' ? truncated.toNumber() : truncated;
  }),
  CONCAT: lazy(1, Number.POSITIVE_INFINITY, (args) =>
    args
      .map((arg) => arg())
      .filter((value) => value !== null)
      .map((value) => outputText(value))
      .join('')
  ),
  CONCAT_WS: lazy(1, Number.POSITIVE_INFINITY, ([separator, ...values]) => {
    const glue = separator?.() ?? null;
    if (glue === null) return null;
    return values
      .map((value) => value())
      .filter((value) => value !== null)
      .map((value) => outputText(value))
      .join(outputText(glue));
  }),
  BTRIM: standardScalar('TRIM'),
  LPAD: strict(2, 3, ([value, length, fill]) => pad(postgresqlText(value), integerOf(length), fill, 'left')),
  RPAD: strict(2, 3, ([value, length, fill]) => pad(postgresqlText(value), integerOf(length), fill, 'right')),
  LEFT: strict(2, 2, ([value, count]) => {
    const characters = codePoints(postgresqlText(value));
    const n = integerOf(count);
    return characters.slice(0, n < 0 ? Math.max(characters.length + n, 0) : n).join('');
  }),
  RIGHT: strict(2, 2, ([value, count]) => {
    const characters = codePoints(postgresqlText(value));
    const n = integerOf(count);
    return characters.slice(n < 0 ? Math.min(-n, characters.length) : Math.max(characters.length - n, 0)).join('');
  }),
  REPEAT: strict(2, 2, ([value, count]) => {
    const text = postgresqlText(value);
    const times = Math.max(integerOf(count), 0);
    checkLength(text.length * times);
    return text.repeat(times);
  }),
  REVERSE: strict(1, 1, ([value]) => codePoints(postgresqlText(value)).toReversed().join('')),
  INITCAP: strict(1, 1, ([value]) =>
    postgresqlText(value).replaceAll(
      /[\p{L}\p{N}]+/gu,
      (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    )
  ),
  STRPOS: strict(2, 2, ([value, search]) => position(postgresqlText(value), postgresqlText(search))),
  POSITION: strict(2, 2, ([value, search]) => position(postgresqlText(value), postgresqlText(search))),
  SPLIT_PART: strict(3, 3, ([value, delimiter, field]) => {
    const n = integerOf(field);
    if (n === 0) throw new SqlRuntimeError('SPLIT_PART の位置に 0 は使えません。');
    const separator = postgresqlText(delimiter);
    const parts = separator === '' ? [postgresqlText(value)] : postgresqlText(value).split(separator);
    return parts.at(n > 0 ? n - 1 : n) ?? '';
  }),
  TRANSLATE: strict(3, 3, ([value, from, to]) => {
    const fromCharacters = codePoints(postgresqlText(from));
    const toCharacters = codePoints(postgresqlText(to));
    return codePoints(postgresqlText(value))
      .map((character) => {
        const index = fromCharacters.indexOf(character);
        return index === -1 ? character : (toCharacters[index] ?? '');
      })
      .join('');
  }),
  REGEXP_LIKE: strict(2, 3, ([value, pattern, flags]) =>
    regex(postgresqlText(pattern), flags === undefined ? '' : postgresqlText(flags)).test(postgresqlText(value))
  ),
  REGEXP_REPLACE: strict(3, 4, ([value, pattern, replacement, flags]) => {
    const flagText = flags === undefined ? '' : postgresqlText(flags);
    const expression = regex(postgresqlText(pattern), flagText.replace('g', ''), flagText.includes('g'));
    const groups = (new RegExp(`${expression.source}|`, 'u').exec('')?.length ?? 1) - 1;
    const template = postgresqlText(replacement);
    // A callback, not a replacement string, so that JavaScript's `$` patterns never apply to PostgreSQL's template.
    return postgresqlText(value).replace(expression, (match: string, ...rest: unknown[]) => {
      const captures = rest.slice(0, groups);
      return template.replaceAll(/\\([1-9&\\])/g, (_escape, escaped: string) => {
        if (escaped === '\\') return '\\';
        return escaped === '&' ? match : String(captures[Number(escaped) - 1] ?? '');
      });
    });
  }),
  REGEXP_SUBSTR: strict(2, 4, ([value, pattern, start, occurrence]) => {
    const text = codePoints(postgresqlText(value));
    const from = start === undefined ? 1 : integerOf(start);
    const nth = occurrence === undefined ? 1 : integerOf(occurrence);
    if (from < 1 || nth < 1) throw new SqlRuntimeError('REGEXP_SUBSTR の位置と回数は 1 以上にしてください。');
    const matches = [
      ...text
        .slice(from - 1)
        .join('')
        .matchAll(regex(postgresqlText(pattern), '', true)),
    ];
    return matches[nth - 1]?.[0] ?? null;
  }),
  SIMILAR_TO_ESCAPE: strict(1, 1, ([pattern]) => similarToRegex(postgresqlText(pattern))),
  [NEXT_VALUE]: strict(2, 2, ([key, name], context) =>
    readSequence(postgresqlText(name), () => context.nextValue(postgresqlText(key), postgresqlText(name)))
  ),
  [CURRENT_VALUE]: strict(2, 2, ([key, name], context) =>
    readSequence(postgresqlText(name), () => context.currentValue(postgresqlText(key), postgresqlText(name)))
  ),
  [SERIES_BOUND]: strict(1, 1, ([value]) => seriesNumber(value)),
  [SERIES_STEP]: strict(1, 1, ([value]) => {
    const step = seriesNumber(value);
    if (toDecimal(step).isZero()) throw new SqlRuntimeError('generate_series の刻みに 0 は使えません。');
    return step;
  }),
  GREATEST: extremumOfArguments(1),
  LEAST: extremumOfArguments(-1),
  SUM: numericAggregate('SUM'),
  AVG: aggregate(1, 1, (context) => {
    const values: SqlNumber[] = [];
    return {
      add: ([value]) => values.push(aggregatedNumber('AVG', value)),
      result: () => {
        if (values.length === 0) return null;
        let total: SqlNumber = values[0];
        for (const value of values.slice(1)) total = arithmetic('+', total, value, context.integerDivision);
        if (typeof total === 'number') return total / values.length;
        return divideNumeric(toDecimal(total), new SqlDecimal(values.length), [scaleOf(total)]);
      },
    };
  }),
  BOOL_AND: booleanAggregate(true),
  BOOL_OR: booleanAggregate(false),
  EVERY: booleanAggregate(true),
  // A null delimiter joins with nothing, and a null value is left out.
  STRING_AGG: aggregate(
    2,
    2,
    () => {
      const parts: string[] = [];
      return {
        add: ([value, delimiter]) => {
          if (value === null) return;
          if (parts.length > 0 && delimiter !== null) parts.push(outputText(delimiter));
          parts.push(outputText(value));
        },
        result: () => (parts.length === 0 ? null : parts.join('')),
      };
    },
    true
  ),
  ARRAY_AGG: aggregate(
    1,
    1,
    () => {
      const items: string[] = [];
      return {
        add: ([value]) => items.push(arrayItem(value)),
        result: () => (items.length === 0 ? null : `{${items.join(',')}}`),
      };
    },
    true
  ),
});

/** PostgreSQL has `round` and `trunc` with places only for `numeric`, as learners meet when rounding an `AVG` of floats. */
function noPlacesForFloat(name: string): never {
  throw new SqlRuntimeError(`関数 ${name}(double precision, integer) はありません。numeric に変換してください。`);
}

function thunks(values: readonly (SqlValue | undefined)[]): (() => SqlValue)[] {
  return values.filter((value) => value !== undefined).map((value) => () => value);
}

function withTextResults(functions: SqlFunctions): SqlFunctions {
  return Object.fromEntries(
    Object.entries(functions).map(([name, definition]) => [
      name,
      TEXT_RESULTS.has(name) ? { ...definition, resultKind: 'text' } : definition,
    ])
  );
}

function seriesNumber(value: Exclude<SqlValue, null>): bigint | SqlDecimal {
  if (typeof value === 'bigint' || value instanceof SqlDecimal) return value;
  throw unsupported('整数と numeric 以外の generate_series');
}

/** The standard aggregate `name`, refusing values other than numbers as {@link aggregatedNumber} does. */
function numericAggregate(name: string): AggregateFunction {
  const definition = standardFunctions[name];
  if (definition?.kind !== 'aggregate') throw new Error(`${name} is not a standard aggregate function`);
  return {
    ...definition,
    start: (context) => {
      const accumulator = definition.start(context);
      return {
        add: (args) => {
          aggregatedNumber(name, args[0]);
          accumulator.add(args);
        },
        result: accumulator.result,
      };
    },
  };
}

/**
 * A value that `SUM` or `AVG` adds up: PostgreSQL has neither of text or dates, and those of intervals are not
 * supported here.
 */
function aggregatedNumber(name: string, value: SqlValue): SqlNumber {
  if (isNumber(value)) return value;
  throw unsupported(`数以外の値の ${name}`);
}

function standardScalar(name: string): ScalarFunction {
  const definition = standardFunctions[name];
  if (definition?.kind !== 'scalar') throw new Error(`${name} is not a standard scalar function`);
  return definition;
}

/** The text a value's output function gives, which `CONCAT` and `||` join: `t` and `f` for truth values. */
export function outputText(value: Exclude<SqlValue, null>): string {
  return typeof value === 'boolean' ? (value ? 't' : 'f') : postgresqlText(value);
}

/** The number of digits after the point that an exact number shows. */
export function scaleOf(value: SqlNumber): number {
  return typeof value === 'bigint' || typeof value === 'number' ? 0 : Math.max(value.decimalPlaces(), 0);
}

function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const difference = value - floor;
  if (difference !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

function pad(text: string, length: number, fill: Exclude<SqlValue, null> | undefined, side: 'left' | 'right'): string {
  checkLength(length);
  const characters = codePoints(text);
  if (length <= 0) return '';
  if (characters.length >= length) return characters.slice(0, length).join('');
  const filler = codePoints(fill === undefined ? ' ' : postgresqlText(fill));
  if (filler.length === 0) return text;
  const padding = Array.from({ length: length - characters.length }, (_, index) => filler[index % filler.length]).join(
    ''
  );
  return side === 'left' ? padding + text : text + padding;
}

/** Text longer than the runtime can hold, which PostgreSQL makes up to 1 GB, is refused before it is built. */
const MAX_TEXT_LENGTH = 10_000_000;

function checkLength(length: number): void {
  if (length > MAX_TEXT_LENGTH) throw unsupported(`${MAX_TEXT_LENGTH.toLocaleString('en-US')} 文字を超える文字列`);
}

function position(text: string, search: string): bigint {
  const index = text.indexOf(search);
  return index === -1 ? 0n : BigInt(codePoints(text.slice(0, index)).length + 1);
}

/** A regular expression of PostgreSQL's flavor, whose common forms JavaScript reads alike. */
function regex(pattern: string, flags: string, global = false): RegExp {
  if (/[^ig]/.test(flags)) throw unsupported(`正規表現のフラグ「${flags}」`);
  if (/\[\[:|\\(?![dDsSwWnrtfv])[A-Za-z]|\(\?[#:=!]|(?<!\\)\[[^\]]*\\[wW]/.test(pattern))
    throw unsupported('この正規表現の書き方');
  try {
    // `s`: PostgreSQL's `.` matches a newline unless newline-sensitive matching is asked for.
    return new RegExp(unicodeEscapes(pattern), `us${flags.includes('i') ? 'i' : ''}${global ? 'g' : ''}`);
  } catch {
    throw new SqlRuntimeError(`正規表現「${pattern}」に誤りがあります。`);
  }
}

/**
 * A pattern whose escaped punctuation, such as `\-`, the `u` flag accepts: that flag allows escaping only the characters
 * that have a meaning in a pattern, where PostgreSQL allows escaping any character that is not a letter or a digit; and
 * whose `\w` and `\W` cover Unicode letters and digits as PostgreSQL's do, where JavaScript's cover ASCII only.
 */
function unicodeEscapes(pattern: string): string {
  return pattern.replaceAll(/\\(.)/gsu, (escape, character: string) => {
    if (character === 'w' || character === 'W') return `[${character === 'W' ? '^' : ''}\\p{L}\\p{Nd}\\p{Nl}_]`;
    return /[\p{L}\p{N}^$\\.*+?()[\]{}|/]/u.test(character) ? escape : `\\u{${character.codePointAt(0)?.toString(16)}}`;
  });
}

/** A `SIMILAR TO` pattern as the regular expression that matches the whole text, as `similar_to_escape` gives it. */
function similarToRegex(pattern: string): string {
  let result = '';
  const characters = codePoints(pattern);
  for (let index = 0; index < characters.length; index++) {
    const character = characters[index];
    if (character === '\\') {
      result += escapedCharacter(characters, ++index);
    } else if (character === '[') {
      const bracket = bracketExpression(characters, index);
      result += bracket.text;
      index = bracket.end;
    } else if (character === '%') result += '.*';
    else if (character === '_') result += '.';
    else if (character === '.' || character === '^' || character === '$') result += `\\${character}`;
    else result += character;
  }
  return `^(${result})$`;
}

function escapedCharacter(characters: readonly string[], index: number): string {
  const character = characters[index];
  if (character === undefined) throw new SqlRuntimeError('SIMILAR TO のパターンがエスケープ文字で終わっています。');
  return `\\${character}`;
}

/**
 * The bracket expression that starts at `start`, whose members copy through unchanged, up to the index of its closing
 * `]`; a `]` right after `[` or `[^` is a member, as in PostgreSQL.
 */
function bracketExpression(characters: readonly string[], start: number): { text: string; end: number } {
  let index = characters[start + 1] === '^' ? start + 2 : start + 1;
  let text = characters.slice(start, index).join('');
  const first = index;
  for (; index < characters.length; index++) {
    const character = characters[index];
    if (character === ']' && index > first) return { text: `${text}]`, end: index };
    text += character === '\\' ? escapedCharacter(characters, ++index) : character === ']' ? String.raw`\]` : character;
  }
  return { text, end: index };
}

function arrayItem(value: SqlValue): string {
  if (value === null) return 'NULL';
  const text = outputText(value);
  return text === '' || /[\s{},"\\]/.test(text) || text.toUpperCase() === 'NULL'
    ? `"${text.replaceAll(/["\\]/g, String.raw`\$&`)}"`
    : text;
}

function extremumOfArguments(sign: 1 | -1): ScalarFunction {
  return lazy(1, Number.POSITIVE_INFINITY, (args, context) => {
    let best: SqlValue = null;
    for (const arg of args) {
      const value = arg();
      if (value !== null && (best === null || sign * compareNonNull(value, best, context) > 0)) best = value;
    }
    return best;
  });
}

function booleanAggregate(all: boolean): AggregateFunction {
  return aggregate(1, 1, () => {
    let result: boolean | null = null;
    return {
      add: ([value]) => {
        if (typeof value !== 'boolean') throw new SqlRuntimeError('真偽値でない値を集計しています。');
        result = result === null ? value : all ? result && value : result || value;
      },
      result: () => result,
    };
  });
}

/**
 * Reads a sequence, refusing as unsupported a missing one named as PostgreSQL names the sequence of a `SERIAL` column
 * (`<table>_<column>_seq`), since this runtime numbers such a column without a sequence.
 */
function readSequence(name: string, read: () => bigint): bigint {
  try {
    return read();
  } catch (error) {
    // The shared storage reports a missing sequence only by this message.
    if (
      name.endsWith('_seq') &&
      error instanceof SqlRuntimeError &&
      error.message === `シーケンス「${name}」がありません。`
    ) {
      throw unsupported('SERIAL 列が作るシーケンス');
    }
    throw error;
  }
}

function strict(
  minArguments: number,
  maxArguments: number,
  call: (
    args: Exclude<SqlValue, null>[],
    context: FunctionContext,
    kinds: Parameters<ScalarFunction['call']>[2]
  ) => SqlValue
): ScalarFunction {
  return {
    kind: 'scalar',
    minArguments,
    maxArguments,
    call: (args, context, kinds) => {
      const values = args.map((arg) => arg());
      return values.every((value) => value !== null) ? call(values as Exclude<SqlValue, null>[], context, kinds) : null;
    },
  };
}

function lazy(
  minArguments: number,
  maxArguments: number,
  call: (args: readonly (() => SqlValue)[], context: FunctionContext) => SqlValue
): ScalarFunction {
  return { kind: 'scalar', minArguments, maxArguments, lazy: true, call };
}

function aggregate(
  minArguments: number,
  maxArguments: number,
  start: (context: FunctionContext) => Accumulator,
  keepsNulls?: boolean
): AggregateFunction {
  return { kind: 'aggregate', minArguments, maxArguments, start, keepsNulls };
}
