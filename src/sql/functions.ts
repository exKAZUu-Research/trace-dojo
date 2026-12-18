// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type { Decimal } from 'decimal.js';

import { SqlRuntimeError } from './errors';
import type { SqlType } from './types';
import {
  arithmetic,
  checkTextLength,
  compareNonNull,
  finiteFloat,
  isNumber,
  negate,
  numberFromText,
  SqlDecimal,
  type SqlNumber,
  type SqlValue,
  textOf,
  toDecimal,
  toFloat,
  type ValueOrder,
} from './values';

/** What a function may read besides its arguments. */
export interface FunctionContext extends ValueOrder {
  integerDivision: 'truncate' | 'exact';
  /** The fixed time that `CURRENT_TIMESTAMP` and the like return, as `YYYY-MM-DD HH:MM:SS`, so every run agrees. */
  now: string;
  /** A generator seeded the same in every run, for the dialects' random functions. */
  random: () => number;
  /** Gives the next number of the sequence of key `key`, named `name` in messages. */
  nextValue: (key: string, name: string) => bigint;
  /** The number that the sequence of key `key` gave last. */
  currentValue: (key: string, name: string) => bigint;
  /** The first number that the last `INSERT` to number rows gave an auto-increment column, as MySQL's `LAST_INSERT_ID()` reads it. */
  firstGeneratedNumber: () => bigint | undefined;
}

/**
 * The kind of type of a function's result, for functions that return dates, which date arithmetic depends on:
 * `'argument'` for a result of the first argument's kind, as `MAX` and `NULLIF` give, `'arguments'` for a result that
 * may be any argument, as `COALESCE` gives, which has the kind that its arguments share, and a function giving the
 * positions of the arguments that the result may be, from the number of arguments, for a result that may be some of
 * them, as Oracle's `DECODE` gives.
 */
export type ResultKind = SqlType['kind'] | 'argument' | 'arguments' | ((argumentCount: number) => readonly number[]);

export interface ScalarFunction {
  kind: 'scalar';
  minArguments: number;
  maxArguments: number;
  /** Evaluates the arguments itself, for functions such as `COALESCE` that skip some. */
  lazy?: boolean;
  resultKind?: ResultKind;
  /** `kinds` are the kinds of type that the query fixes for the arguments, for functions that convert by them. */
  call: (
    args: readonly (() => SqlValue)[],
    context: FunctionContext,
    kinds: readonly (SqlType['kind'] | undefined)[]
  ) => SqlValue;
}

export interface AggregateFunction {
  kind: 'aggregate';
  minArguments: number;
  maxArguments: number;
  /** Whether `f(*)` is allowed, as for `COUNT(*)`, which then counts rows. */
  acceptsStar?: boolean;
  /** 1 for `MAX` and -1 for `MIN`, which take the value of one row, the row that `ungroupedColumns: 'any'` reads. */
  extremum?: 1 | -1;
  resultKind?: ResultKind;
  /** Whether the accumulator also sees rows whose arguments are null, as PostgreSQL's `ARRAY_AGG` keeps them. */
  keepsNulls?: boolean;
  /**
   * Starts an accumulation; unless `keepsNulls`, the accumulator never sees rows whose arguments are null, except for
   * `COUNT(*)`.
   */
  start: (context: FunctionContext) => Accumulator;
}

export interface Accumulator {
  add: (args: readonly SqlValue[]) => void;
  result: () => SqlValue;
}

/** A function that only a window calls, such as `ROW_NUMBER`. */
export interface WindowFunction {
  kind: 'window';
  minArguments: number;
  maxArguments: number;
  resultKind?: ResultKind;
  evaluate: (row: WindowRow, context: FunctionContext) => SqlValue;
}

/** One row of a window partition, as a window function sees it. */
export interface WindowRow {
  /** The row's position in its partition, from 0. */
  index: number;
  /** The number of rows in the partition. */
  size: number;
  /** The rows (as positions) that the window's `ORDER BY` puts on par with this row: from `peerStart` to before `peerEnd`. */
  peerStart: number;
  peerEnd: number;
  /** The number of peer groups before this row's. */
  peerGroup: number;
  /** The frame: from `frameStart` to before `frameEnd`. */
  frameStart: number;
  frameEnd: number;
  /** The value of the call's `index`th argument at the partition's row `row`. */
  argument: (index: number, row: number) => SqlValue;
}

export type SqlFunction = ScalarFunction | AggregateFunction | WindowFunction;
export type SqlFunctions = Readonly<Record<string, SqlFunction>>;

/** A function that returns null when an argument is null. */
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

function numberArgument(value: Exclude<SqlValue, null>): SqlNumber {
  if (isNumber(value)) return value;
  if (typeof value === 'string') return numberFromText(value);
  throw new SqlRuntimeError('数でない値を数として使っています。');
}

function integerArgument(value: Exclude<SqlValue, null>): number {
  const number = numberArgument(value);
  return Number(toDecimal(number).truncated().toFixed(0));
}

function textArgument(value: Exclude<SqlValue, null>): string {
  return textOf(value);
}

/**
 * More places than any value of the runtime has digits on either side of the point, so that rounding to more leaves
 * the value as it is and rounding to fewer gives 0, without overflowing decimal.js.
 */
const MAX_ROUNDING_PLACES = 1000;

function roundNumber(value: SqlNumber, requestedPlaces: number): SqlNumber {
  const places = Math.min(Math.max(requestedPlaces, -MAX_ROUNDING_PLACES), MAX_ROUNDING_PLACES);
  if (typeof value === 'bigint') {
    if (places >= 0) return value;
    return BigInt(roundDecimal(toDecimal(value), places, SqlDecimal.ROUND_HALF_UP).toFixed(0));
  }
  const rounded = roundDecimal(toDecimal(value), places, SqlDecimal.ROUND_HALF_UP);
  return typeof value === 'number' ? rounded.toNumber() : rounded;
}

/** Rounds to `places` digits after the point, which may be negative to round to tens, hundreds, and so on. */
function roundDecimal(value: SqlDecimal, places: number, rounding: Decimal.Rounding): SqlDecimal {
  if (places >= 0) return value.toDecimalPlaces(places, rounding);
  const unit = new SqlDecimal(10).pow(-places);
  return value.dividedBy(unit).toDecimalPlaces(0, rounding).times(unit);
}

function substring(text: string, start: number, length: number | undefined): string {
  const characters = [...text];
  // The standard counts from 1 and lets a start before the text shorten what the length takes.
  const end = length === undefined ? characters.length : start + length - 1;
  if (length !== undefined && length < 0) throw new SqlRuntimeError('SUBSTRING の長さに負の数は使えません。');
  return characters.slice(Math.max(start - 1, 0), Math.max(end, 0)).join('');
}

function trimFunction(side: 'both' | 'leading' | 'trailing'): ScalarFunction {
  return strict(1, 2, ([value, characters]) => {
    const text = textArgument(value);
    const set = new Set(characters === undefined ? [' '] : [...textArgument(characters)]);
    const chars = [...text];
    let start = 0;
    let end = chars.length;
    if (side !== 'trailing') while (start < end && set.has(chars[start])) start++;
    if (side !== 'leading') while (end > start && set.has(chars[end - 1])) end--;
    return chars.slice(start, end).join('');
  });
}

function mathFunction(apply: (value: number) => number): ScalarFunction {
  return strict(1, 1, ([value]) => {
    const result = apply(toFloat(numberArgument(value)));
    if (Number.isNaN(result)) throw new SqlRuntimeError('数学関数の引数が範囲の外です。');
    return finiteFloat(result);
  });
}

function extremum(sign: 1 | -1): AggregateFunction {
  return {
    kind: 'aggregate',
    minArguments: 1,
    maxArguments: 1,
    resultKind: 'argument',
    extremum: sign,
    start: (context) => {
      let best: SqlValue = null;
      return {
        add: ([value]) => {
          if (value === null) return;
          if (best === null || sign * compareNonNull(value, best, context) > 0) best = value;
        },
        result: () => best,
      };
    },
  };
}

function sumOf(values: readonly SqlNumber[], context: FunctionContext): SqlNumber | null {
  let total: SqlNumber | undefined;
  for (const value of values)
    total = total === undefined ? value : arithmetic('+', total, value, context.integerDivision);
  return total ?? null;
}

function rankFunction(rank: (row: WindowRow) => SqlValue): WindowFunction {
  return { kind: 'window', minArguments: 0, maxArguments: 0, evaluate: rank };
}

function offsetFunction(direction: 1 | -1): WindowFunction {
  return {
    kind: 'window',
    minArguments: 1,
    maxArguments: 3,
    resultKind: 'argument',
    evaluate: (row) => {
      const offsetValue = row.argument(1, row.index);
      const offset = offsetValue === null ? 1 : integerArgument(offsetValue);
      const target = row.index + direction * offset;
      if (target < 0 || target >= row.size) return row.argument(2, row.index);
      return row.argument(0, target);
    },
  };
}

/** The functions of the SQL standard, plus common ones that all four databases have. */
export const standardFunctions: SqlFunctions = {
  ABS: strict(1, 1, ([value]) => {
    const number = numberArgument(value);
    return toDecimal(number).isNegative() ? negate(number) : number;
  }),
  MOD: strict(2, 2, ([left, right], context) =>
    arithmetic('%', numberArgument(left), numberArgument(right), context.integerDivision)
  ),
  ROUND: strict(1, 2, ([value, places]) =>
    roundNumber(numberArgument(value), places === undefined ? 0 : integerArgument(places))
  ),
  CEIL: strict(1, 1, ([value]) => ceilOrFloor(numberArgument(value), SqlDecimal.ROUND_CEIL)),
  CEILING: strict(1, 1, ([value]) => ceilOrFloor(numberArgument(value), SqlDecimal.ROUND_CEIL)),
  FLOOR: strict(1, 1, ([value]) => ceilOrFloor(numberArgument(value), SqlDecimal.ROUND_FLOOR)),
  SIGN: strict(1, 1, ([value]) => BigInt(toDecimal(numberArgument(value)).comparedTo(0))),
  POWER: strict(2, 2, ([base, exponent]) => {
    const result = toFloat(numberArgument(base)) ** toFloat(numberArgument(exponent));
    if (Number.isNaN(result)) throw new SqlRuntimeError('POWER の引数が範囲の外です。');
    return finiteFloat(result);
  }),
  SQRT: mathFunction(Math.sqrt),
  EXP: mathFunction(Math.exp),
  LN: mathFunction((value) => (value > 0 ? Math.log(value) : Number.NaN)),
  UPPER: strict(1, 1, ([value]) => textArgument(value).toUpperCase()),
  LOWER: strict(1, 1, ([value]) => textArgument(value).toLowerCase()),
  CHAR_LENGTH: strict(1, 1, ([value]) => BigInt([...textArgument(value)].length)),
  CHARACTER_LENGTH: strict(1, 1, ([value]) => BigInt([...textArgument(value)].length)),
  LENGTH: strict(1, 1, ([value]) => BigInt([...textArgument(value)].length)),
  SUBSTRING: strict(2, 3, ([value, start, length]) =>
    substring(textArgument(value), integerArgument(start), length === undefined ? undefined : integerArgument(length))
  ),
  SUBSTR: strict(2, 3, ([value, start, length]) =>
    substring(textArgument(value), integerArgument(start), length === undefined ? undefined : integerArgument(length))
  ),
  TRIM: trimFunction('both'),
  LTRIM: trimFunction('leading'),
  RTRIM: trimFunction('trailing'),
  REPLACE: strict(3, 3, ([value, from, to]) => {
    const text = textArgument(value);
    const pattern = textArgument(from);
    if (pattern === '') return text;
    const replacement = textArgument(to);
    checkTextLength(text.length + (text.split(pattern).length - 1) * (replacement.length - pattern.length));
    // A function keeps `$&` and `$$` in the replacement as written, as the databases do.
    return text.replaceAll(pattern, () => replacement);
  }),
  CONCAT: {
    kind: 'scalar',
    minArguments: 1,
    maxArguments: Number.POSITIVE_INFINITY,
    call: (args) =>
      args
        .map((arg) => arg())
        .filter((value) => value !== null)
        .map((value) => textOf(value))
        .join(''),
  },
  COALESCE: {
    kind: 'scalar',
    minArguments: 1,
    maxArguments: Number.POSITIVE_INFINITY,
    resultKind: 'arguments',
    lazy: true,
    call: (args) => {
      for (const arg of args) {
        const value = arg();
        if (value !== null) return value;
      }
      return null;
    },
  },
  NULLIF: {
    kind: 'scalar',
    minArguments: 2,
    maxArguments: 2,
    resultKind: 'argument',
    call: ([left, right], context) => {
      const value = left();
      const other = right();
      return value !== null && other !== null && compareNonNull(value, other, context) === 0 ? null : value;
    },
  },
  CURRENT_DATE: {
    kind: 'scalar',
    minArguments: 0,
    maxArguments: 0,
    resultKind: 'date',
    call: (_args, context) => context.now.slice(0, 10),
  },
  CURRENT_TIMESTAMP: {
    kind: 'scalar',
    minArguments: 0,
    maxArguments: 0,
    resultKind: 'timestamp',
    call: (_args, context) => context.now,
  },
  LOCALTIMESTAMP: {
    kind: 'scalar',
    minArguments: 0,
    maxArguments: 0,
    resultKind: 'timestamp',
    call: (_args, context) => context.now,
  },
  CURRENT_TIME: { kind: 'scalar', minArguments: 0, maxArguments: 0, call: (_args, context) => context.now.slice(11) },
  COUNT: {
    kind: 'aggregate',
    minArguments: 1,
    maxArguments: 1,
    acceptsStar: true,
    start: () => {
      let count = 0n;
      return {
        add: () => {
          count++;
        },
        result: () => count,
      };
    },
  },
  SUM: {
    kind: 'aggregate',
    minArguments: 1,
    maxArguments: 1,
    start: (context) => {
      const values: SqlNumber[] = [];
      return {
        add: ([value]) => {
          if (value !== null) values.push(numberArgument(value));
        },
        result: () => sumOf(values, context),
      };
    },
  },
  AVG: {
    kind: 'aggregate',
    minArguments: 1,
    maxArguments: 1,
    start: (context) => {
      const values: SqlNumber[] = [];
      return {
        add: ([value]) => {
          if (value !== null) values.push(numberArgument(value));
        },
        result: () => {
          const total = sumOf(values, context);
          if (total === null) return null;
          // The average of exact numbers is exact, whichever way the dialect divides integers.
          return arithmetic('/', typeof total === 'bigint' ? toDecimal(total) : total, BigInt(values.length), 'exact');
        },
      };
    },
  },
  MIN: extremum(-1),
  MAX: extremum(1),
  ROW_NUMBER: rankFunction((row) => BigInt(row.index + 1)),
  RANK: rankFunction((row) => BigInt(row.peerStart + 1)),
  DENSE_RANK: rankFunction((row) => BigInt(row.peerGroup + 1)),
  PERCENT_RANK: rankFunction((row) => (row.size <= 1 ? 0 : row.peerStart / (row.size - 1))),
  CUME_DIST: rankFunction((row) => row.peerEnd / row.size),
  NTILE: {
    kind: 'window',
    minArguments: 1,
    maxArguments: 1,
    evaluate: (row) => {
      const value = row.argument(0, row.index);
      if (value === null) return null;
      const buckets = integerArgument(value);
      if (buckets <= 0) throw new SqlRuntimeError('NTILE の引数は 1 以上にしてください。');
      // The first `size % buckets` buckets have one row more than the others.
      const small = Math.floor(row.size / buckets);
      const large = small + 1;
      const largeCount = row.size % buckets;
      const inLarge = largeCount * large;
      return BigInt(
        row.index < inLarge
          ? Math.floor(row.index / large) + 1
          : largeCount + Math.floor((row.index - inLarge) / small) + 1
      );
    },
  },
  LAG: offsetFunction(-1),
  LEAD: offsetFunction(1),
  FIRST_VALUE: {
    kind: 'window',
    minArguments: 1,
    maxArguments: 1,
    resultKind: 'argument',
    evaluate: (row) => (row.frameStart < row.frameEnd ? row.argument(0, row.frameStart) : null),
  },
  LAST_VALUE: {
    kind: 'window',
    minArguments: 1,
    maxArguments: 1,
    resultKind: 'argument',
    evaluate: (row) => (row.frameStart < row.frameEnd ? row.argument(0, row.frameEnd - 1) : null),
  },
  NTH_VALUE: {
    kind: 'window',
    minArguments: 2,
    maxArguments: 2,
    resultKind: 'argument',
    evaluate: (row) => {
      const value = row.argument(1, row.index);
      if (value === null) return null;
      const nth = integerArgument(value);
      if (nth <= 0) throw new SqlRuntimeError('NTH_VALUE の 2 番目の引数は 1 以上にしてください。');
      const position = row.frameStart + nth - 1;
      return position < row.frameEnd ? row.argument(0, position) : null;
    },
  },
};

function ceilOrFloor(value: SqlNumber, rounding: Decimal.Rounding): SqlNumber {
  if (typeof value === 'bigint') return value;
  const rounded = toDecimal(value).toDecimalPlaces(0, rounding);
  return typeof value === 'number' ? rounded.toNumber() : rounded;
}
