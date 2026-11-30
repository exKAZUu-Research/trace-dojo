import { coreTypes, interfaceType } from '../types';
import { define, newList, throwUnavailable } from './nativeSupport';

define('Stopwatch._now', (runtime) => runtime.events.elapsedNanoseconds());

/**
 * Locales whose short name for a zone of their own region is the OS's abbreviation for it, as JST, EST, CET, IST or
 * AEDT: a locale names another region's zone by an offset or by a name of its own usage (en-IN's GST for Dubai, where
 * the OS says +04), and a locale of another language by a name of that language (de-DE's MEZ for CET). Asked of every
 * zone of their regions, only Adak (HAST for HST), Eucla, Lord Howe, Chatham and the Azores get a name the OS does not
 * give, which Intl cannot tell apart from the right ones.
 */
const TIME_ZONE_NAME_LOCALES = [
  'ja-JP',
  'en-US',
  'en-CA',
  'en-MX',
  'en-GB',
  'en-IE',
  'en-PT',
  'en-ES',
  'en-FR',
  'en-BE',
  'en-NL',
  'en-DE',
  'en-CH',
  'en-AT',
  'en-IT',
  'en-DK',
  'en-SE',
  'en-FI',
  'en-GR',
  'en-NG',
  'en-KE',
  'en-ZA',
  'en-IN',
  'en-HK',
  'en-AU',
  'en-NZ',
];

/** The zones of a locale's region, or none where the host's Intl cannot tell them. */
function regionZones(locale: string): readonly string[] {
  const value = new Intl.Locale(locale) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };
  return value.getTimeZones?.() ?? value.timeZones ?? [];
}

/** The locale whose short names are the OS's for the zone: en-US's for UTC, which no region holds. */
function abbreviatingLocale(zone: string): string | undefined {
  if (/^(?:Etc\/)?UTC$/u.test(zone)) return 'en-US';
  return TIME_ZONE_NAME_LOCALES.find((locale) => regionZones(locale).includes(zone));
}

// The local time zone is the host's, as the VM's is the machine's.
define('DateTime._getCurrentMicros', (runtime) => runtime.events.currentMicroseconds());
/** The host zone's offset, in seconds, at a time clamped to the range the OS tells it for. */
function offsetForClampedSeconds(seconds: bigint): bigint {
  return BigInt(-new Date(Number(seconds) * 1000).getTimezoneOffset() * 60);
}
define('DateTime._timeZoneOffsetInSecondsForClampedSeconds', (_runtime, _self, [seconds]) =>
  offsetForClampedSeconds(seconds as bigint)
);
define('DateTime._timeZoneNameForClampedSeconds', (runtime, _self, [seconds]) => {
  const locale = abbreviatingLocale(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  const name = locale
    ? new Intl.DateTimeFormat(locale, { timeZoneName: 'short' })
        .formatToParts(new Date(Number(seconds) * 1000))
        .find((part) => part.type === 'timeZoneName')?.value
    : undefined;
  // Where the locale has no abbreviation for the zone at that time, it gives an offset such as GMT+10, where the OS may
  // name the zone JDT or +04; so the name is not known.
  if (name && /^[A-Za-z]+$/u.test(name)) return name;
  return throwUnavailable(runtime, '略称の分からないタイムゾーンでの DateTime の timeZoneName');
});

const MICROS_PER_MILLISECOND = 1000n;
const MICROS_PER_SECOND = 1_000_000n;
const MICROS_PER_MINUTE = 60n * MICROS_PER_SECOND;
const MICROS_PER_HOUR = 60n * MICROS_PER_MINUTE;
const MICROS_PER_DAY = 24n * MICROS_PER_HOUR;
const DAYS_UNTIL_MONTH = [
  [0n, 31n, 59n, 90n, 120n, 151n, 181n, 212n, 243n, 273n, 304n, 334n],
  [0n, 31n, 60n, 91n, 121n, 152n, 182n, 213n, 244n, 274n, 305n, 335n],
];

/** Dart's `%` on ints, whose result is never negative. */
function modulo(a: bigint, b: bigint): bigint {
  const remainder = a % b;
  return remainder < 0n ? remainder + b : remainder;
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/** Dart's division rounding toward negative infinity, as DateTime's _flooredDivision does. */
function flooredDivision(a: bigint, b: bigint): bigint {
  return (a - (a < 0n ? b - 1n : 0n)) / b;
}

/** The year of a day since 1970 and the day within it, counted from 0, as the SDK's _computeUpperPart finds them. */
function yearAndDay(daysSince1970: bigint): { year: bigint; days: bigint; isLeap: boolean } {
  const daysIn4Years = 4n * 365n + 1n;
  const daysIn100Years = 25n * daysIn4Years - 1n;
  const daysIn400Years = 4n * daysIn100Years + 1n;
  const days1970To2000 = 30n * 365n + 7n;
  const daysOffset = 1000n * daysIn400Years + 5n * daysIn400Years - days1970To2000;
  let days = daysSince1970 + daysOffset;
  let year = 400n * (days / daysIn400Years) - 400_000n;
  days = days % daysIn400Years;
  days--;
  const yd1 = days / daysIn100Years;
  days = days % daysIn100Years;
  year += 100n * yd1;
  days++;
  const yd2 = days / daysIn4Years;
  days = days % daysIn4Years;
  year += 4n * yd2;
  days--;
  const yd3 = days / 365n;
  days = days % 365n;
  year += yd3;
  const isLeap = (yd1 === 0n || yd2 !== 0n) && yd3 === 0n;
  return { year, days: isLeap ? days + 1n : days, isLeap };
}

/**
 * The SDK's DateTime._computeUpperPart, step for step: the calendar parts of a local time in microseconds, by the
 * _*_INDEX constants (microsecond, millisecond, second, minute, hour, day, weekday, month, year).
 */
function computeUpperPart(localMicros: bigint): bigint[] {
  const daysSince1970 = flooredDivision(localMicros, MICROS_PER_DAY);
  const { year, days, isLeap } = yearAndDay(daysSince1970);
  const daysUntilMonth = DAYS_UNTIL_MONTH[isLeap ? 1 : 0] as bigint[];
  let month = 12;
  while ((daysUntilMonth[month - 1] as bigint) > days) month--;
  return [
    modulo(localMicros, MICROS_PER_MILLISECOND),
    modulo(flooredDivision(localMicros, MICROS_PER_MILLISECOND), 1000n),
    modulo(flooredDivision(localMicros, MICROS_PER_SECOND), 60n),
    modulo(flooredDivision(localMicros, MICROS_PER_MINUTE), 60n),
    modulo(flooredDivision(localMicros, MICROS_PER_HOUR), 24n),
    days - (daysUntilMonth[month - 1] as bigint) + 1n,
    modulo(daysSince1970 + 3n, 7n) + 1n,
    BigInt(month),
    year,
  ];
}

define('DateTime._computeUpperPart', (runtime, _self, [localMicros]) =>
  newList(runtime, interfaceType(coreTypes.int), computeUpperPart(localMicros as bigint), false)
);

/** The SDK's DateTime._dayFromYear: the days from 1970 to the start of the year. */
function dayFromYear(year: bigint): bigint {
  return (
    365n * (year - 1970n) +
    flooredDivision(year - 1969n, 4n) -
    flooredDivision(year - 1901n, 100n) +
    flooredDivision(year - 1601n, 400n)
  );
}

function isLeapYear(year: bigint): boolean {
  return modulo(year, 4n) === 0n && (modulo(year, 16n) === 0n || modulo(year, 100n) !== 0n);
}

/** The SDK's DateTime._equivalentYear: a year from 2008 to 2035 with the same leap and weekday as the year. */
function equivalentYear(year: bigint): bigint {
  const recentYear = (isLeapYear(year) ? 1956n : 1967n) + modulo(dayFromYear(year) + 4n, 7n) * 12n;
  return 2008n + modulo(recentYear - 2008n, 28n);
}

/** The SDK's DateTime._yearsFromSecondsSinceEpoch. */
function yearsFromSecondsSinceEpoch(secondsSinceEpoch: bigint): bigint {
  const daysIn4Years = 4n * 365n + 1n;
  const daysIn100Years = 25n * daysIn4Years - 1n;
  const daysYear2098 = daysIn100Years + 6n * daysIn4Years;
  const days = secondsSinceEpoch / 86_400n;
  if (days > 0n && days < daysYear2098) return 1970n + (4n * days + 2n) / daysIn4Years;
  return computeUpperPart(secondsSinceEpoch * MICROS_PER_SECOND)[8] as bigint;
}

/**
 * The SDK's DateTime._equivalentSeconds, step for step: the seconds since the epoch of the time, moved to an
 * equivalent year when it is outside the range the OS tells a zone's offset for.
 */
function equivalentSeconds(microsecondsSinceEpoch: bigint): bigint {
  let secondsSinceEpoch = flooredDivision(microsecondsSinceEpoch, MICROS_PER_SECOND);
  if (abs(secondsSinceEpoch) > 0x7f_ff_ff_ffn) {
    const year = yearsFromSecondsSinceEpoch(secondsSinceEpoch);
    secondsSinceEpoch += (dayFromYear(equivalentYear(year)) - dayFromYear(year)) * 86_400n;
  }
  return secondsSinceEpoch;
}

define('DateTime._equivalentSeconds', (_runtime, _self, [microsecondsSinceEpoch]) =>
  equivalentSeconds(microsecondsSinceEpoch as bigint)
);

/** The SDK's DateTime._timeZoneOffsetInSeconds, in microseconds. */
function offsetMicros(microsecondsSinceEpoch: bigint): bigint {
  return offsetForClampedSeconds(equivalentSeconds(microsecondsSinceEpoch)) * MICROS_PER_SECOND;
}

/**
 * The SDK's DateTime._toLocalTimeOffset, step for step: the offset to take from a local time read as UTC to give its
 * time, choosing as the SDK does in a gap or an overlap of the zone's offsets.
 */
function toLocalTimeOffset(microsecondsSinceEpoch: bigint): bigint {
  let offset = offsetMicros(microsecondsSinceEpoch);
  if (offset !== 0n) {
    const offset2 = offsetMicros(microsecondsSinceEpoch - offset);
    if (offset2 !== offset) {
      const offset3 = offsetMicros(microsecondsSinceEpoch - offset2);
      return offset2 <= offset3 ? offset2 : offset3;
    }
    offset = offset2;
  }
  const offset4 = offsetMicros(microsecondsSinceEpoch - offset - 2n * MICROS_PER_HOUR);
  if (offset4 > offset) {
    if (offset4 === offset + 2n * MICROS_PER_HOUR) return offset4;
    const offset5 = offsetMicros(microsecondsSinceEpoch - offset4);
    if (offset5 === offset4) return offset4;
  }
  return offset;
}

const MAX_MICROSECONDS_SINCE_EPOCH = 8_640_000_000_000_000n * MICROS_PER_MILLISECOND;

/** The SDK's DateTime._brokenDownDateToValue, step for step: the time of a date's parts, or null out of range. */
define('DateTime._brokenDownDateToValue', (_runtime, _self, args) => {
  const [year0, month0, day, hour, minute, second, millisecond, microsecond] = args as bigint[];
  let year = year0 as bigint;
  let month = (month0 as bigint) - 1n;
  if (month >= 12n) {
    year += month / 12n;
    month = modulo(month, 12n);
  } else if (month < 0n) {
    const realMonth = modulo(month, 12n);
    year += (month - realMonth) / 12n;
    month = realMonth;
  }
  const days =
    (day as bigint) - 1n + (DAYS_UNTIL_MONTH[isLeapYear(year) ? 1 : 0] as bigint[])[Number(month)]! + dayFromYear(year);
  let micros =
    days * MICROS_PER_DAY +
    (hour as bigint) * MICROS_PER_HOUR +
    (minute as bigint) * MICROS_PER_MINUTE +
    (second as bigint) * MICROS_PER_SECOND +
    (millisecond as bigint) * MICROS_PER_MILLISECOND +
    (microsecond as bigint);
  if (args[8] !== true) {
    if (abs(micros) > MAX_MICROSECONDS_SINCE_EPOCH + MICROS_PER_DAY) return;
    micros -= toLocalTimeOffset(micros);
  }
  if (abs(micros) > MAX_MICROSECONDS_SINCE_EPOCH) return;
  return micros;
});
