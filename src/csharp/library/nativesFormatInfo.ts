import {
  type Culture,
  type CultureDatePattern,
  type CultureInfoState,
  FormatInfoState,
  type FormatKind,
  requireCurrency,
  requireGregorian,
  requireMonthAbbreviations,
} from '../cultures';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import type { MethodSymbol, Type } from '../types';
import { CsObject, type Value } from '../values';
import { typeObject } from './nativesCore';
import { currentObject, invariantObject } from './nativesGlobalization';
import { callImplementation, fail, failOutOfRange, libraryType, newArray, unsupportedCall } from './support';

/**
 * `NumberFormatInfo` and `DateTimeFormatInfo` of a culture, read from the data that formatting uses. Each is read-only
 * when its `CultureInfo` is, and setting a property throws .NET's `InvalidOperationException` then; a writable one,
 * of a `new CultureInfo`, cannot be changed in this grader, since formatting reads the culture's data.
 */
const NUMBER_FORMAT = 'System.Globalization.NumberFormatInfo';
const DATE_TIME_FORMAT = 'System.Globalization.DateTimeFormatInfo';

function formatObject(call: NativeCall, cultureInfo: Value, kind: FormatKind): CsObject {
  const state = (cultureInfo as CsObject).native as CultureInfoState;
  let object = state.formats[kind];
  if (!object) {
    if (kind === 'dateTime') requireGregorian(state.culture, call.row);
    object = new CsObject(libraryType(call, kind === 'number' ? NUMBER_FORMAT : DATE_TIME_FORMAT), []);
    object.native = new FormatInfoState(state.culture, state.isReadOnly, kind);
    state.formats[kind] = object;
  }
  return object;
}

function stateOf(receiver: Value): FormatInfoState {
  return (receiver as CsObject).native as FormatInfoState;
}

function cultureOf(receiver: Value): Culture {
  return stateOf(receiver).culture;
}

/** A property's setter, which a read-only object rejects as .NET does. */
function setter(type: string): NativeMethod {
  return (call, receiver) => {
    if (stateOf(receiver).isReadOnly) fail('System.InvalidOperationException', 'Instance is read-only.');
    return unsupportedCall(call, `${type.slice(type.lastIndexOf('.') + 1)} の変更`);
  };
}

/** The getter and setter natives of each property, by the property's name. */
function properties(type: string, getters: Record<string, NativeMethod>): Record<string, NativeMethod> {
  const natives: Record<string, NativeMethod> = {};
  for (const [name, getter] of Object.entries(getters)) {
    natives[`${type}.get_${name}`] = getter;
    natives[`${type}.set_${name}`] = setter(type);
  }
  return natives;
}

/** The full name of the type that a `Type` object stands for, or an empty name for null. */
function typeNameOf(formatType: Value): string {
  const type = formatType instanceof CsObject ? (formatType.native as Type | string) : undefined;
  if (typeof type === 'string') return type;
  return type?.kind === 'named' ? type.symbol.fullName : '';
}

/** A format object's `GetFormat`, which gives the object itself for its own type and null for another. */
function ownFormat(type: string): NativeMethod {
  return (_call, receiver, [formatType]) => (typeNameOf(formatType as Value) === type ? receiver : undefined);
}

/** The format object of the type that `GetFormat` asks for, or null for another type. */
function getFormat(call: NativeCall, cultureInfo: Value, formatType: Value): Value {
  const name = typeNameOf(formatType);
  if (name === NUMBER_FORMAT) return formatObject(call, cultureInfo, 'number');
  if (name === DATE_TIME_FORMAT) return formatObject(call, cultureInfo, 'dateTime');
  return undefined;
}

/**
 * `GetInstance`: the provider itself when it is a format object of the kind, else what its `GetFormat` gives for the
 * kind, or the current culture's for null or for a provider that gives none.
 */
function formatInstance(kind: FormatKind): NativeMethod {
  const typeName = kind === 'number' ? NUMBER_FORMAT : DATE_TIME_FORMAT;
  const isFormat = (value: Value): value is CsObject =>
    value instanceof CsObject && value.native instanceof FormatInfoState && value.type.symbol.fullName === typeName;
  return (call, _receiver, [provider]) => {
    if (isFormat(provider as Value)) return provider as Value;
    if (provider !== undefined) {
      const getFormatMethod = call.frame.runtime.library
        .typeNamed('System.IFormatProvider')
        .methods.find((method) => method.name === 'GetFormat') as MethodSymbol;
      const format = callImplementation(call, getFormatMethod, provider as Value, [
        typeObject(call, libraryType(call, typeName)),
      ]);
      if (isFormat(format)) return format;
    }
    return formatObject(call, currentObject(call, 'current'), kind);
  };
}

const cultureValue =
  (read: (culture: Culture) => string | number): NativeMethod =>
  (_call, receiver) =>
    read(cultureOf(receiver));
const currency =
  (read: (culture: Culture) => string | number): NativeMethod =>
  (_call, receiver) => {
    requireCurrency(cultureOf(receiver));
    return read(cultureOf(receiver));
  };
const groupSizes: NativeMethod = (call, receiver) =>
  newArray(call, libraryType(call, 'System.Int32'), [...cultureOf(receiver).symbols.groupSizes]);

defineNatives({
  'System.Globalization.CultureInfo.get_NumberFormat': (call, receiver) => formatObject(call, receiver, 'number'),
  'System.Globalization.CultureInfo.get_DateTimeFormat': (call, receiver) => formatObject(call, receiver, 'dateTime'),
  'System.Globalization.CultureInfo.GetFormat': (call, receiver, [formatType]) =>
    getFormat(call, receiver, formatType as Value),
  // A writable format object of its own would need formatting that reads it instead of a culture's data.
  [`${NUMBER_FORMAT}..ctor`]: (call) => unsupportedCall(call, 'NumberFormatInfo の作成'),
  [`${NUMBER_FORMAT}.get_CurrentInfo`]: (call) => formatObject(call, currentObject(call, 'current'), 'number'),
  [`${NUMBER_FORMAT}.get_InvariantInfo`]: (call) => formatObject(call, invariantObject(call), 'number'),
  [`${NUMBER_FORMAT}.GetInstance`]: formatInstance('number'),
  [`${NUMBER_FORMAT}.get_IsReadOnly`]: (_call, receiver) => stateOf(receiver).isReadOnly,
  [`${NUMBER_FORMAT}.GetFormat`]: ownFormat(NUMBER_FORMAT),
  ...properties(NUMBER_FORMAT, {
    NumberDecimalSeparator: cultureValue((culture) => culture.symbols.decimalSeparator),
    NumberGroupSeparator: cultureValue((culture) => culture.symbols.groupSeparator),
    NegativeSign: cultureValue((culture) => culture.symbols.negativeSign),
    PositiveSign: cultureValue((culture) => culture.symbols.positiveSign),
    NaNSymbol: cultureValue((culture) => culture.symbols.nan),
    PositiveInfinitySymbol: cultureValue((culture) => culture.symbols.positiveInfinity),
    NegativeInfinitySymbol: cultureValue((culture) => culture.symbols.negativeInfinity),
    PercentSymbol: cultureValue((culture) => culture.symbols.percentSymbol),
    PerMilleSymbol: cultureValue((culture) => culture.symbols.perMilleSymbol),
    PercentDecimalSeparator: cultureValue((culture) => culture.symbols.decimalSeparator),
    PercentGroupSeparator: cultureValue((culture) => culture.symbols.groupSeparator),
    CurrencySymbol: currency((culture) => culture.currencySymbol),
    CurrencyDecimalSeparator: cultureValue((culture) => culture.symbols.decimalSeparator),
    CurrencyGroupSeparator: cultureValue((culture) => culture.symbols.groupSeparator),
    NumberDecimalDigits: cultureValue((culture) => culture.numberDecimalDigits),
    PercentDecimalDigits: cultureValue((culture) => culture.percentDecimalDigits),
    CurrencyDecimalDigits: currency((culture) => culture.currencyDecimalDigits),
    NumberNegativePattern: cultureValue((culture) => culture.patterns.numberNegative),
    PercentPositivePattern: cultureValue((culture) => culture.patterns.percentPositive),
    PercentNegativePattern: cultureValue((culture) => culture.patterns.percentNegative),
    CurrencyPositivePattern: currency((culture) => culture.patterns.currencyPositive),
    CurrencyNegativePattern: currency((culture) => culture.patterns.currencyNegative),
    NumberGroupSizes: groupSizes,
    PercentGroupSizes: groupSizes,
    CurrencyGroupSizes: groupSizes,
  }),
});

/** A copy of a culture's names with .NET's empty name after them: the thirteenth month of a 13-month calendar. */
function names(call: NativeCall, values: readonly string[], length: number): Value {
  const padded = [...values];
  while (padded.length < length) padded.push('');
  return newArray(call, libraryType(call, 'System.String'), padded);
}

const pattern =
  (letter: CultureDatePattern): NativeMethod =>
  (_call, receiver) =>
    cultureOf(receiver).datePatterns[letter];

function monthIndex(call: NativeCall, month: Value): number {
  const value = month as number;
  if (value < 1 || value > 13)
    failOutOfRange(call, 'month', 'Valid values are between 1 and 13, inclusive.', String(value));
  return value - 1;
}

function dayIndex(call: NativeCall, day: Value): number {
  const value = day as number;
  if (value < 0 || value > 6)
    failOutOfRange(call, 'dayofweek', 'Valid values are between Sunday and Saturday, inclusive.', String(value));
  return value;
}

defineNatives({
  [`${DATE_TIME_FORMAT}..ctor`]: (call) => unsupportedCall(call, 'DateTimeFormatInfo の作成'),
  [`${DATE_TIME_FORMAT}.get_CurrentInfo`]: (call) => formatObject(call, currentObject(call, 'current'), 'dateTime'),
  [`${DATE_TIME_FORMAT}.get_InvariantInfo`]: (call) => formatObject(call, invariantObject(call), 'dateTime'),
  [`${DATE_TIME_FORMAT}.GetInstance`]: formatInstance('dateTime'),
  [`${DATE_TIME_FORMAT}.get_IsReadOnly`]: (_call, receiver) => stateOf(receiver).isReadOnly,
  // The same in every culture, as .NET's constants.
  [`${DATE_TIME_FORMAT}.get_RFC1123Pattern`]: () => "ddd, dd MMM yyyy HH':'mm':'ss 'GMT'",
  [`${DATE_TIME_FORMAT}.get_SortableDateTimePattern`]: () => "yyyy'-'MM'-'dd'T'HH':'mm':'ss",
  [`${DATE_TIME_FORMAT}.get_UniversalSortableDateTimePattern`]: () => "yyyy'-'MM'-'dd HH':'mm':'ss'Z'",
  [`${DATE_TIME_FORMAT}.GetFormat`]: ownFormat(DATE_TIME_FORMAT),
  ...properties(DATE_TIME_FORMAT, {
    ShortDatePattern: pattern('d'),
    LongDatePattern: pattern('D'),
    ShortTimePattern: pattern('t'),
    LongTimePattern: pattern('T'),
    FullDateTimePattern: pattern('F'),
    MonthDayPattern: pattern('M'),
    YearMonthPattern: pattern('Y'),
    DateSeparator: cultureValue((culture) => culture.dateSeparator),
    TimeSeparator: cultureValue((culture) => culture.timeSeparator),
    AMDesignator: cultureValue((culture) => culture.amDesignator),
    PMDesignator: cultureValue((culture) => culture.pmDesignator),
    MonthNames: (call, receiver) => names(call, cultureOf(receiver).monthNames, 13),
    AbbreviatedMonthNames: (call, receiver) => names(call, abbreviatedMonths(receiver), 13),
    MonthGenitiveNames: (call, receiver) => names(call, cultureOf(receiver).monthGenitiveNames, 13),
    AbbreviatedMonthGenitiveNames: (call, receiver) => {
      abbreviatedMonths(receiver);
      return names(call, cultureOf(receiver).abbreviatedMonthGenitiveNames, 13);
    },
    DayNames: (call, receiver) => names(call, cultureOf(receiver).dayNames, 7),
    AbbreviatedDayNames: (call, receiver) => names(call, cultureOf(receiver).abbreviatedDayNames, 7),
  }),
  [`${DATE_TIME_FORMAT}.GetMonthName`]: (call, receiver, [month]) =>
    cultureOf(receiver).monthNames[monthIndex(call, month as Value)] ?? '',
  [`${DATE_TIME_FORMAT}.GetAbbreviatedMonthName`]: (call, receiver, [month]) =>
    abbreviatedMonths(receiver)[monthIndex(call, month as Value)] ?? '',
  [`${DATE_TIME_FORMAT}.GetDayName`]: (call, receiver, [day]) =>
    cultureOf(receiver).dayNames[dayIndex(call, day as Value)],
  [`${DATE_TIME_FORMAT}.GetAbbreviatedDayName`]: (call, receiver, [day]) =>
    cultureOf(receiver).abbreviatedDayNames[dayIndex(call, day as Value)],
});

function abbreviatedMonths(receiver: Value): readonly string[] {
  const culture = cultureOf(receiver);
  requireMonthAbbreviations(culture);
  return culture.abbreviatedMonthNames;
}
