// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type { Decimal } from 'decimal.js';

import { unsupported } from '../errors';
import {
  type AggregateFunction,
  type FunctionContext,
  type ScalarFunction,
  type SqlFunctions,
  standardFunctions,
} from '../functions';
import {
  arithmetic,
  compareNumbers,
  isNumber,
  negate,
  SqlDecimal,
  type SqlNumber,
  type SqlValue,
  toDecimal,
  toFloat,
} from '../values';
import { collationKey, compareCollated } from './collation';
import {
  addInterval,
  datePart,
  dayDifference,
  dayName,
  dayOfYear,
  daysInMonth,
  formatDate,
  formatWithSpecifiers,
  monthName,
  parseWithSpecifiers,
  readDateTime,
  timePart,
  timestampDifference,
  weekOfYear,
} from './dates';
import { expandReplacement, groupCount, regexOf } from './regex';
import { arithmeticResult, mysqlQuotient, mysqlText, numberPrefixOfText, scaleOf, withScale } from './values';

/** The function behind `a DIV b`, named so that no query can call it by name. */
export const DIV_OPERATOR = 'a DIV b';

/** The functions behind `TRIM(LEADING s FROM t)` and its kin, named so that no query can call them by name. */
export const TRIM_OPERATORS = { BOTH: 'TRIM BOTH', LEADING: 'TRIM LEADING', TRAILING: 'TRIM TRAILING' } as const;

/** The aggregate behind `GROUP_CONCAT(... SEPARATOR s)`, which takes the separator as its last argument. */
export const GROUP_CONCAT_WITH_SEPARATOR = 'GROUP_CONCAT SEPARATOR';

/** The functions behind `date + INTERVAL n unit` and `date - INTERVAL n unit`, which take the unit as text. */
export const DATE_ADD_INTERVAL = 'DATE_ADD INTERVAL';

const encoder = new TextEncoder();

/** The longest text that `REPEAT`, `LPAD` and `RPAD` build, beyond which a typo would exhaust the browser's memory. */
const MAX_TEXT_LENGTH = 10_000_000;

/** MySQL's default `group_concat_max_len`, the bytes at which `GROUP_CONCAT` cuts its result. */
const GROUP_CONCAT_MAX_LENGTH = 1024;

/** The standard functions MySQL has, leaving out CURRENT_TIME, whose TIME value the runtime has no type for. */
const { CURRENT_TIME: _currentTime, ...sharedFunctions } = standardFunctions;

/** The functions of MySQL 8.4 that learners use, which replace the standard ones where MySQL differs. */
export const mysqlFunctions: SqlFunctions = {
  ...sharedFunctions,
  [DIV_OPERATOR]: strict(2, 2, ([left, right]) => {
    const divisor = toDecimal(numberOf(right));
    if (divisor.isZero()) return null;
    return BigInt(toDecimal(numberOf(left)).dividedBy(divisor).truncated().toFixed(0));
  }),
  MOD: strict(2, 2, ([left, right], context) => {
    const [dividend, divisor] = [numberOf(left), numberOf(right)];
    if (toDecimal(divisor).isZero()) return null;
    return arithmeticResult('%', dividend, divisor, arithmetic('%', dividend, divisor, context.integerDivision));
  }),
  ROUND: strict(1, 2, ([value, places]) =>
    roundTo(numberOf(value), places === undefined ? 0 : integerOf(places), SqlDecimal.ROUND_HALF_UP)
  ),
  TRUNCATE: strict(2, 2, ([value, places]) => roundTo(numberOf(value), integerOf(places), SqlDecimal.ROUND_DOWN)),
  ABS: strict(1, 1, ([value]) => {
    const number = numberOf(value);
    return toDecimal(number).isNegative() ? arithmeticResult('-', 0n, number, negate(number)) : number;
  }),
  SQRT: strict(1, 1, ([value]) => {
    const number = toFloat(numberOf(value));
    return number < 0 ? null : Math.sqrt(number);
  }),
  POW: standardFunctions.POWER,
  IFNULL: {
    kind: 'scalar',
    minArguments: 2,
    maxArguments: 2,
    lazy: true,
    resultKind: 'arguments',
    call: ([value, otherwise]) => value() ?? otherwise(),
  },
  CONCAT: strict(1, Number.POSITIVE_INFINITY, (args) => args.map((value) => mysqlText(value)).join('')),
  CONCAT_WS: {
    kind: 'scalar',
    minArguments: 2,
    maxArguments: Number.POSITIVE_INFINITY,
    call: ([separator, ...args]) => {
      const separatorValue = separator();
      if (separatorValue === null) return null;
      return args
        .map((arg) => arg())
        .filter((value) => value !== null)
        .map((value) => mysqlText(value))
        .join(mysqlText(separatorValue));
    },
  },
  LENGTH: strict(1, 1, ([value]) => BigInt(encoder.encode(mysqlText(value)).length)),
  OCTET_LENGTH: strict(1, 1, ([value]) => BigInt(encoder.encode(mysqlText(value)).length)),
  UPPER: changeCase('upper'),
  UCASE: changeCase('upper'),
  LOWER: changeCase('lower'),
  LCASE: changeCase('lower'),
  CHAR_LENGTH: strict(1, 1, ([value]) => BigInt([...mysqlText(value)].length)),
  CHARACTER_LENGTH: strict(1, 1, ([value]) => BigInt([...mysqlText(value)].length)),
  REPLACE: strict(3, 3, ([value, from, to]) => {
    const search = mysqlText(from);
    const replacement = mysqlText(to);
    // A function keeps `$&` and `$$` in the replacement as written, as MySQL does.
    return search === '' ? mysqlText(value) : mysqlText(value).replaceAll(search, () => replacement);
  }),
  SUBSTRING: strict(2, 3, ([value, start, length]) =>
    substring(mysqlText(value), integerOf(start), length === undefined ? undefined : integerOf(length))
  ),
  SUBSTR: strict(2, 3, ([value, start, length]) =>
    substring(mysqlText(value), integerOf(start), length === undefined ? undefined : integerOf(length))
  ),
  MID: strict(3, 3, ([value, start, length]) => substring(mysqlText(value), integerOf(start), integerOf(length))),
  LEFT: strict(2, 2, ([value, length]) => [...mysqlText(value)].slice(0, Math.max(integerOf(length), 0)).join('')),
  RIGHT: strict(2, 2, ([value, length]) => {
    const count = integerOf(length);
    return count <= 0 ? '' : [...mysqlText(value)].slice(-count).join('');
  }),
  LOCATE: strict(2, 3, ([needle, haystack, start]) =>
    locate(mysqlText(needle), mysqlText(haystack), start === undefined ? 1 : integerOf(start))
  ),
  POSITION: strict(2, 2, ([needle, haystack]) => locate(mysqlText(needle), mysqlText(haystack))),
  INSTR: strict(2, 2, ([haystack, needle]) => locate(mysqlText(needle), mysqlText(haystack))),
  SUBSTRING_INDEX: strict(3, 3, ([value, delimiterValue, countValue]) => {
    const text = mysqlText(value);
    const delimiter = mysqlText(delimiterValue);
    const count = integerOf(countValue);
    if (delimiter === '' || count === 0) return '';
    const parts = text.split(delimiter);
    return (count > 0 ? parts.slice(0, count) : parts.slice(count)).join(delimiter);
  }),
  LPAD: pad('left'),
  RPAD: pad('right'),
  REPEAT: strict(2, 2, ([value, count]) => {
    const text = mysqlText(value);
    const times = Math.max(integerOf(count), 0);
    checkLength([...text].length * times);
    return text.repeat(times);
  }),
  REVERSE: strict(1, 1, ([value]) => [...mysqlText(value)].toReversed().join('')),
  TRIM: trim('both', ' '),
  LTRIM: trim('leading', ' '),
  RTRIM: trim('trailing', ' '),
  [TRIM_OPERATORS.BOTH]: trim('both'),
  [TRIM_OPERATORS.LEADING]: trim('leading'),
  [TRIM_OPERATORS.TRAILING]: trim('trailing'),
  GROUP_CONCAT: groupConcat(false),
  [GROUP_CONCAT_WITH_SEPARATOR]: groupConcat(true),
  LAST_INSERT_ID: {
    kind: 'scalar',
    minArguments: 0,
    maxArguments: 0,
    call: (_args, context) => context.firstGeneratedNumber() ?? 0n,
  },
  SUM: {
    kind: 'aggregate',
    minArguments: 1,
    maxArguments: 1,
    start: () => {
      const values: SqlNumber[] = [];
      return {
        add: ([value]) => {
          if (value !== null) values.push(numberOf(value));
        },
        result: () => sum(values),
      };
    },
  },
  NOW: standardFunctions.CURRENT_TIMESTAMP,
  SYSDATE: standardFunctions.CURRENT_TIMESTAMP,
  CURDATE: standardFunctions.CURRENT_DATE,
  DATE: { ...dateFunction((date) => formatDate(date)), resultKind: 'date' },
  YEAR: datePartFunction('YEAR'),
  MONTH: datePartFunction('MONTH'),
  DAY: datePartFunction('DAY'),
  DAYOFMONTH: datePartFunction('DAY'),
  HOUR: strict(1, 1, ([value]) => timePart(value, 'HOUR') ?? null),
  MINUTE: strict(1, 1, ([value]) => timePart(value, 'MINUTE') ?? null),
  SECOND: strict(1, 1, ([value]) => timePart(value, 'SECOND') ?? null),
  EXTRACT: strict(2, 2, ([unit, value]) => timePart(value, mysqlText(unit)) ?? null),
  DAYOFWEEK: dateFunction((date) => BigInt(date.getUTCDay() + 1)),
  WEEKDAY: dateFunction((date) => BigInt((date.getUTCDay() + 6) % 7)),
  DAYNAME: dateFunction((date) => dayName(date)),
  MONTHNAME: dateFunction((date) => monthName(date)),
  QUARTER: datePartFunction('QUARTER'),
  WEEK: strict(1, 2, ([value, mode]) => {
    if (mode !== undefined && integerOf(mode) !== 0) throw unsupported('WEEK のモード（0 以外）');
    const date = readDateTime(value);
    return date ? BigInt(weekOfYear(date.date)) : null;
  }),
  DAYOFYEAR: dateFunction((date) => BigInt(dayOfYear(date))),
  LAST_DAY: {
    ...dateFunction((date) =>
      formatDate(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), daysInMonth(date))))
    ),
    resultKind: 'date',
  },
  DATEDIFF: strict(2, 2, ([left, right]) => {
    const leftDate = readDateTime(left);
    const rightDate = readDateTime(right);
    return leftDate && rightDate ? dayDifference(leftDate.date, rightDate.date) : null;
  }),
  DATE_FORMAT: dateFunction(
    (date, _hasTime, [format]) => formatWithSpecifiers(date, mysqlText(format as Exclude<SqlValue, null>)),
    2
  ),
  // A date, or a date and time, which date arithmetic reads the same way.
  STR_TO_DATE: {
    ...strict(2, 2, ([text, format]) => parseWithSpecifiers(mysqlText(text), mysqlText(format))),
    resultKind: 'date',
  },
  [DATE_ADD_INTERVAL]: intervalFunction(1),
  DATE_ADD: intervalFunction(1),
  DATE_SUB: intervalFunction(-1),
  ADDDATE: intervalFunction(1),
  SUBDATE: intervalFunction(-1),
  TIMESTAMPDIFF: strict(3, 3, ([unit, from, to]) => {
    const [fromDate, toDate] = [readDateTime(from), readDateTime(to)];
    return fromDate && toDate ? timestampDifference(mysqlText(unit), fromDate.date, toDate.date) : null;
  }),
  GREATEST: { ...extreme(1), resultKind: 'arguments' },
  LEAST: { ...extreme(-1), resultKind: 'arguments' },
  REGEXP_LIKE: strict(2, 3, ([value, pattern, matchType]) => regexOf(pattern, matchType).test(mysqlText(value))),
  REGEXP_INSTR: strict(2, 4, ([value, pattern, position, occurrence]) => {
    const match = nthMatch(value, pattern, position, occurrence);
    return match ? BigInt(match.position + 1) : 0n;
  }),
  REGEXP_SUBSTR: strict(2, 5, ([value, pattern, position, occurrence, matchType]) => {
    const match = nthMatch(value, pattern, position, occurrence, matchType);
    return match ? match.text : null;
  }),
  REGEXP_REPLACE: strict(3, 6, ([value, pattern, replacement, position, occurrence, matchType]) => {
    rejectRegexPosition(position);
    const target = occurrence === undefined ? 0 : integerOf(occurrence);
    const regex = regexOf(pattern, matchType, 'g');
    const groups = groupCount(regex);
    let count = 0;
    return mysqlText(value).replace(regex, (...match: unknown[]) => {
      count++;
      if (target !== 0 && count !== target) return match[0] as string;
      return expandReplacement(mysqlText(replacement), match.slice(0, groups + 1) as (string | undefined)[]);
    });
  }),
  FORMAT: strict(2, 2, ([value, places]) => {
    const digits = Math.min(Math.max(integerOf(places), 0), 30);
    const [whole, fraction] = toDecimal(numberOf(value)).toFixed(digits, SqlDecimal.ROUND_HALF_UP).split('.');
    const grouped = whole.replaceAll(/\B(?=(\d{3})+$)/g, ',');
    return fraction === undefined ? grouped : `${grouped}.${fraction}`;
  }),
  AVG: {
    kind: 'aggregate',
    minArguments: 1,
    maxArguments: 1,
    start: () => {
      const values: SqlNumber[] = [];
      return {
        add: ([value]) => {
          if (value !== null) values.push(numberOf(value));
        },
        result: () => average(values),
      };
    },
  },
};

/**
 * `UPPER` and `LOWER`, which map each character by its simple mapping to one character, as MySQL does: `ß` stays `ß`
 * in upper case, and so does `ΰ`, whose full mapping adds marks.
 */
function changeCase(to: 'upper' | 'lower'): ScalarFunction {
  return strict(1, 1, ([value]) =>
    [...mysqlText(value)]
      .map((character) => {
        // `İ`, whose simple lower case is `i`, is the one letter whose full mapping (`i` and a dot) differs from it.
        if (to === 'lower' && character === 'İ') return 'i';
        const mapped = to === 'upper' ? character.toUpperCase() : character.toLowerCase();
        return [...mapped].length === 1 ? mapped : character;
      })
      .join('')
  );
}

/** MySQL's `SUBSTRING`: a start of 0 gives an empty string, and a negative start counts from the end. */
function substring(text: string, start: number, length: number | undefined): string {
  const characters = [...text];
  if (start === 0 || (length !== undefined && length <= 0)) return '';
  const from = start > 0 ? start - 1 : characters.length + start;
  if (from < 0) return '';
  return characters.slice(from, length === undefined ? undefined : from + length).join('');
}

/** The position (from 1) of `needle` in `haystack` from the position `start`, comparing as the collation does. */
function locate(needle: string, haystack: string, start = 1): bigint {
  if (start < 1) return 0n;
  const characters = [...haystack];
  const needleKey = collationKey(needle);
  const width = [...needle].length;
  for (let index = start - 1; index + width <= characters.length; index++) {
    if (collationKey(characters.slice(index, index + width).join('')) === needleKey) return BigInt(index + 1);
  }
  return 0n;
}

function pad(side: 'left' | 'right'): ScalarFunction {
  return strict(3, 3, ([value, lengthValue, fillValue]) => {
    const characters = [...mysqlText(value)];
    const length = integerOf(lengthValue);
    if (length < 0) return null;
    if (characters.length >= length) return characters.slice(0, length).join('');
    const fill = [...mysqlText(fillValue)];
    if (fill.length === 0) return null;
    checkLength(length);
    const padding = Array.from({ length: length - characters.length }, (_, index) => fill[index % fill.length]);
    return (side === 'left' ? [...padding, ...characters] : [...characters, ...padding]).join('');
  });
}

function checkLength(length: number): void {
  if (length > MAX_TEXT_LENGTH) throw unsupported(`${MAX_TEXT_LENGTH.toLocaleString('en-US')} 文字を超える文字列`);
}

/** `TRIM` and its kin: with `remove`, a call of the string to remove and the text; without, a call of the text. */
function trim(side: 'both' | 'leading' | 'trailing', remove?: string): ScalarFunction {
  const count = remove === undefined ? 2 : 1;
  return strict(count, count, ([value, removeValue]) =>
    stripRepeated(mysqlText(value), remove ?? mysqlText(removeValue as Exclude<SqlValue, null>), side)
  );
}

/** Removes a whole string, repeated, from the ends: `TRIM(BOTH 'ab' FROM 'ababc')` is `'c'`. */
function stripRepeated(text: string, remove: string, side: 'both' | 'leading' | 'trailing'): string {
  if (remove === '') return text;
  let result = text;
  if (side !== 'trailing') while (result.startsWith(remove)) result = result.slice(remove.length);
  if (side !== 'leading') while (result.endsWith(remove)) result = result.slice(0, -remove.length);
  return result;
}

/**
 * Rounds or truncates to `places` digits after the point, which may be negative. A decimal shows at most the digits it
 * had: `ROUND(1.2, 3)` is `1.2`.
 */
function roundTo(value: SqlNumber, places: number, rounding: Decimal.Rounding): SqlNumber {
  const unit = new SqlDecimal(10).pow(-places);
  const rounded = toDecimal(value).dividedBy(unit).toDecimalPlaces(0, rounding).times(unit);
  if (typeof value === 'number') return rounded.toNumber();
  if (typeof value === 'bigint') return BigInt(rounded.toFixed(0));
  return withScale(rounded, Math.max(0, Math.min(places, scaleOf(value))));
}

function datePartFunction(unit: string): ScalarFunction {
  return dateFunction((date) => datePart(date, unit));
}

function dateFunction(
  call: (date: Date, hasTime: boolean, args: Exclude<SqlValue, null>[]) => SqlValue,
  argumentCount = 1
): ScalarFunction {
  return strict(argumentCount, argumentCount, ([value, ...rest]) => {
    const date = readDateTime(value);
    return date ? call(date.date, date.hasTime, rest) : null;
  });
}

/** `DATE_ADD` and its kin, whose result date arithmetic reads as a date, whether the date was given as one or as text. */
function intervalFunction(sign: 1 | -1): ScalarFunction {
  return {
    ...strict(3, 3, ([value, amount, unit]) => {
      const date = readDateTime(value);
      return date ? addInterval(date, sign * integerOf(amount), mysqlText(unit)) : null;
    }),
    resultKind: 'date',
  };
}

/**
 * `GREATEST` (`sign` 1) and `LEAST` (`sign` -1), which compare text by the collation when any argument is text, and
 * numbers otherwise, giving the type that all the numbers fit.
 */
function extreme(sign: 1 | -1): ScalarFunction {
  return strict(2, Number.POSITIVE_INFINITY, (args) => {
    if (args.some((value) => typeof value === 'string')) {
      return extremeOf(
        args.map((value) => mysqlText(value)),
        (left, right) => sign * compareCollated(left, right)
      );
    }
    const numbers = args.map((value) => numberOf(value));
    const best = extremeOf(numbers, (left, right) => sign * compareNumbers(left, right));
    if (numbers.some((number) => typeof number === 'number')) return toFloat(best);
    const decimals = numbers.filter((number) => number instanceof SqlDecimal);
    if (decimals.length === 0) return best;
    return withScale(new SqlDecimal(toDecimal(best)), Math.max(...decimals.map((decimal) => scaleOf(decimal))));
  });
}

/** The first of `values` that no later value exceeds by `compare`. */
function extremeOf<T>(values: readonly T[], compare: (left: T, right: T) => number): T {
  let best = values[0];
  for (const value of values.slice(1)) if (compare(value, best) > 0) best = value;
  return best;
}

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

/** `GROUP_CONCAT`, which joins the non-null rows' values, each the concatenation of its arguments. */
function groupConcat(withSeparator: boolean): AggregateFunction {
  return {
    kind: 'aggregate',
    minArguments: withSeparator ? 2 : 1,
    maxArguments: Number.POSITIVE_INFINITY,
    start: () => {
      const parts: string[] = [];
      let separator = ',';
      return {
        add: (args) => {
          const values = (withSeparator ? args.slice(0, -1) : args) as Exclude<SqlValue, null>[];
          if (withSeparator) separator = mysqlText(args.at(-1) as Exclude<SqlValue, null>);
          parts.push(values.map((value) => mysqlText(value)).join(''));
        },
        result: () => (parts.length === 0 ? null : withinBytes(parts.join(separator), GROUP_CONCAT_MAX_LENGTH)),
      };
    },
  };
}

/** The longest start of `text` whose UTF-8 takes at most `limit` bytes, cut between characters. */
function withinBytes(text: string, limit: number): string {
  let bytes = 0;
  let end = 0;
  for (const character of text) {
    bytes += encoder.encode(character).length;
    if (bytes > limit) return text.slice(0, end);
    end += character.length;
  }
  return text;
}

/** The `occurrence`th match (from 1) of `pattern` in `value`, with its position in characters from 0. */
function nthMatch(
  value: Exclude<SqlValue, null>,
  pattern: Exclude<SqlValue, null>,
  position: Exclude<SqlValue, null> | undefined,
  occurrence: Exclude<SqlValue, null> | undefined,
  matchType?: Exclude<SqlValue, null>
): { position: number; text: string } | undefined {
  rejectRegexPosition(position);
  const wanted = occurrence === undefined ? 1 : integerOf(occurrence);
  const text = mysqlText(value);
  let count = 0;
  for (const match of text.matchAll(regexOf(pattern, matchType, 'g'))) {
    if (++count !== wanted) continue;
    // The spread counts characters. It goes through a variable because oxlint's no-useless-spread takes
    // `text.slice(...)` for an array and its fix would count UTF-16 units.
    const before = text.slice(0, match.index);
    return { position: [...before].length, text: match[0] };
  }
  return undefined;
}

/**
 * Rejects a starting position other than 1 in the regular expression functions: searching from a later character
 * would need `^`, `\b` and look-behind to see the text before it, as MySQL's search does.
 */
function rejectRegexPosition(position: Exclude<SqlValue, null> | undefined): void {
  if (position !== undefined && integerOf(position) !== 1) throw unsupported('正規表現の関数の開始位置（1 以外）');
}

function integerOf(value: Exclude<SqlValue, null>): number {
  return Number(toDecimal(numberOf(value)).toDecimalPlaces(0, SqlDecimal.ROUND_HALF_UP).toFixed(0));
}

/** A number from a value as MySQL converts it, reading the number that text starts with. */
export function numberOf(value: Exclude<SqlValue, null>): SqlNumber {
  if (isNumber(value)) return value;
  if (typeof value === 'boolean') return BigInt(value);
  return numberPrefixOfText(value);
}

/** MySQL's `SUM`, whose result keeps the largest scale of the decimals it adds. */
function sum(values: readonly SqlNumber[]): SqlValue {
  if (values.length === 0) return null;
  const total = totalOf(values);
  return total.value instanceof SqlDecimal ? withScale(total.value, total.scale) : total.value;
}

/** MySQL's `AVG`: of exact numbers, their sum divided as `/` divides; of floats, a float. */
function average(values: readonly SqlNumber[]): SqlValue {
  if (values.length === 0) return null;
  const { value, scale } = totalOf(values);
  if (typeof value === 'number') return value / values.length;
  return mysqlQuotient(withScale(new SqlDecimal(toDecimal(value)), scale), new SqlDecimal(values.length));
}

/** The sum of numbers, a float if any is one, and the largest scale among them. */
function totalOf(values: readonly SqlNumber[]): { value: SqlNumber; scale: number } {
  let value: SqlNumber = 0n;
  let scale = 0;
  for (const number of values) {
    if (number instanceof SqlDecimal) scale = Math.max(scale, scaleOf(number));
    if (typeof value === 'number' || typeof number === 'number') value = toFloat(value) + toFloat(number);
    else if (typeof value === 'bigint' && typeof number === 'bigint') value = value + number;
    else value = toDecimal(value).plus(toDecimal(number));
  }
  return { value, scale };
}
