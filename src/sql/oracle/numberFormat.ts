import { SqlRuntimeError } from '../errors';
import { numberFromText, SqlDecimal, type SqlNumber, toDecimal } from '../values';

interface NumberFormat {
  fillMode: boolean;
  dollar: boolean;
  /** The integer part's placeholders, `9`, `0` and `,`. */
  integer: string;
  /** The fraction's placeholders, `9` and `0`, or `undefined` without a decimal point. */
  fraction: string | undefined;
}

/** Reads a number format model such as `FM99,999.00`; elements beyond these are rejected as unsupported. */
function numberFormat(format: string): NumberFormat {
  const match = /^(FM)?(\$)?([09,]*)(?:\.([09]*))?$/i.exec(format.trim());
  if (!match) throw new SqlRuntimeError(`数の書式「${format}」は、この採点環境では使えません。`);
  const [, fm, dollar, integer = '', fraction] = match;
  return { fillMode: fm !== undefined, dollar: dollar !== undefined, integer, fraction };
}

/** `TO_CHAR(number, format)`: a column as wide as the format plus one place for the sign, or `#`s when it overflows. */
export function formatNumberWith(value: SqlNumber, format: string): string {
  const model = numberFormat(format);
  const places = model.fraction?.length ?? 0;
  const rounded = toDecimal(value).toDecimalPlaces(places, SqlDecimal.ROUND_HALF_UP);
  const [integerDigits, fractionDigits = ''] = rounded.abs().toFixed(places).split('.');
  const width = format.trim().length - (model.fillMode ? 2 : 0) + 1;
  const integer = integerText(integerDigits, places, model);
  if (integer === undefined) return '#'.repeat(width);
  const body = `${model.dollar ? '$' : ''}${integer}${fractionText(fractionDigits, model)}`;
  const signed = `${rounded.isNegative() && !rounded.isZero() ? '-' : ''}${body}`;
  return model.fillMode ? signed : signed.padStart(width);
}

/**
 * The integer part in the format's placeholders, or `undefined` when it has more digits than they hold. A zero before
 * the point shows only under a `0` placeholder, unless the format has no fraction.
 */
function integerText(digits: string, places: number, model: NumberFormat): string | undefined {
  const placeholders = model.integer.replaceAll(',', '');
  const firstZero = placeholders.indexOf('0');
  const minimum = firstZero === -1 ? 0 : placeholders.length - firstZero;
  let shown = digits === '0' && (places > 0 || placeholders.length === 0) ? '' : digits;
  if (shown === '' && minimum === 0 && places === 0) shown = '0';
  shown = shown.padStart(minimum, '0');
  if (shown.length > placeholders.length) return undefined;
  // Digits fill the placeholders from the right; a group separator shows only after the first digit.
  const aligned = shown.padStart(placeholders.length);
  let text = '';
  let slot = 0;
  for (const placeholder of model.integer) {
    if (placeholder === ',') text += text.trim() === '' ? ' ' : ',';
    else text += aligned[slot++];
  }
  return text.trimStart();
}

/** The fraction after the point; under `FM`, the trailing zeros that `9` placeholders hold are dropped. */
function fractionText(digits: string, model: NumberFormat): string {
  if (model.fraction === undefined) return '';
  if (!model.fillMode) return `.${digits}`;
  const optional = /9*$/.exec(model.fraction)?.[0].length ?? 0;
  const fixed = digits.length - optional;
  return `.${digits.slice(0, fixed)}${digits.slice(fixed).replace(/0+$/, '')}`;
}

/** `TO_NUMBER(text, format)`: reads text written by the format, ignoring its group separators and currency sign. */
export function parseNumberWith(text: string, format: string): SqlNumber {
  const model = numberFormat(format);
  let digits = text.trim();
  if (model.integer.includes(',')) digits = digits.replaceAll(',', '');
  if (model.dollar) digits = digits.replace('$', '');
  try {
    return numberFromText(digits);
  } catch {
    throw new SqlRuntimeError(`「${text}」は書式「${format}」の数ではありません。`);
  }
}
