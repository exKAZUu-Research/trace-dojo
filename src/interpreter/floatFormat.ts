/**
 * Formats doubles as macOS's libc does for `%f`, `%e`, `%g`, and `%a`: from the exact binary value, rounded to the
 * requested digits using macOS rounding rules.
 */

/** The exact magnitude of a finite double as `mantissa * 2^exponent`. */
export function exactParts(value: number): { mantissa: bigint; exponent: number } {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7_ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  return biased === 0
    ? { mantissa: fraction, exponent: -1074 }
    : { mantissa: fraction | (1n << 52n), exponent: biased - 1075 };
}

/** A finite double as an exact signed integer mantissa times a power of two. */
export function exactBinary(value: number): { mantissa: bigint; exponent: number } {
  const { mantissa, exponent } = exactParts(value);
  return { mantissa: value < 0 ? -mantissa : mantissa, exponent };
}

/** The exact value of a finite double's magnitude as `digits / 10 ** scale`. */
export function exactDecimalFraction(value: number): { digits: bigint; scale: number } {
  const { mantissa, exponent } = exactParts(value);
  // mantissa / 2^k = mantissa * 5^k / 10^k
  if (exponent >= 0) return { digits: mantissa << BigInt(exponent), scale: 0 };
  return { digits: mantissa * 5n ** BigInt(-exponent), scale: -exponent };
}

/**
 * The exact decimal digits of a finite double's magnitude without leading or trailing zeros ("0" for zero), and where
 * the decimal point goes: the value is 0.digits × 10^point.
 */
export function exactDecimal(value: number): { digits: string; point: number } {
  if (value === 0) return { digits: '0', point: 1 };
  const { digits, scale } = exactDecimalFraction(value);
  const text = digits.toString();
  return { digits: text.replace(/0+$/, ''), point: text.length - scale };
}

/**
 * Rounds a digit string to `count` digits with ties to even, returning the rounded digits (exactly `count` of them,
 * or `count + 1` when rounding carries into a new leading digit).
 */
export function roundDigits(digits: string, count: number): { digits: string; carried: boolean } {
  if (count < 0) return { digits: '', carried: false };
  if (digits.length <= count) return { digits: digits.padEnd(count, '0'), carried: false };
  const kept = digits.slice(0, count);
  const rest = digits.slice(count);
  const first = Number(rest[0]);
  let roundUp: boolean;
  if (first > 5) roundUp = true;
  else if (first < 5) roundUp = false;
  else if (/[1-9]/.test(rest.slice(1))) roundUp = true;
  else roundUp = count > 0 ? Number(kept[count - 1]) % 2 === 1 : false;
  if (!roundUp) return { digits: kept, carried: false };
  const incremented = (BigInt(kept || '0') + 1n).toString().padStart(count, '0');
  if (incremented.length > count) return { digits: incremented, carried: true };
  return { digits: incremented, carried: false };
}

/** `%.<precision>f` of a finite non-negative double, without its sign. */
export function formatFixed(value: number, precision: number): string {
  if (value === 0) return precision > 0 ? `0.${'0'.repeat(precision)}` : '0';
  const { digits, point } = exactDecimal(value);
  const exponent = point - 1;
  // The number of digits kept: those before the point plus `precision` after it.
  const count = exponent + 1 + precision;
  let integerPart: string;
  let fraction: string;
  if (count <= 0) {
    // The first digit lies past the last kept place, so the value rounds to 0 or to one unit of that place.
    const roundsUp = count === 0 && roundDigits(digits, 0).carried;
    const units = roundsUp ? '1' : '0';
    const padded = units.padStart(precision + 1, '0');
    integerPart = padded.slice(0, padded.length - precision);
    fraction = padded.slice(padded.length - precision);
  } else {
    const { digits: rounded, carried } = roundDigits(digits, count);
    const integerLength = exponent + 1 + (carried ? 1 : 0);
    const all = integerLength > 0 ? rounded : '0'.repeat(-integerLength) + rounded;
    const split = Math.max(integerLength, 0);
    integerPart = all.slice(0, split) || '0';
    fraction = all.slice(split, split + precision).padEnd(precision, '0');
  }
  integerPart = integerPart.replace(/^0+(?=\d)/, '');
  return precision > 0 ? `${integerPart}.${fraction}` : integerPart;
}

/** The digits and exponent of a finite non-negative double rounded to `significant` digits, as `%e` shows it. */
export function scientificParts(value: number, significant: number): { digits: string; exponent: number } {
  if (value === 0) return { digits: '0'.repeat(significant), exponent: 0 };
  const { digits, point } = exactDecimal(value);
  const { digits: rounded, carried } = roundDigits(digits, significant);
  return { digits: carried ? rounded.slice(0, significant) : rounded, exponent: point - (carried ? 0 : 1) };
}

function exponentText(exponent: number): string {
  const sign = exponent < 0 ? '-' : '+';
  return `${sign}${String(Math.abs(exponent)).padStart(2, '0')}`;
}

/** `%.<precision>e` of a finite non-negative double, without its sign. */
export function formatScientific(value: number, precision: number, alternate: boolean): string {
  const { digits, exponent } = scientificParts(value, precision + 1);
  const mantissa = precision > 0 || alternate ? `${digits[0]}.${digits.slice(1)}` : digits[0];
  return `${mantissa}e${exponentText(exponent)}`;
}

/** `%.<precision>g` of a finite non-negative double, without its sign. */
export function formatGeneral(value: number, precision: number, alternate: boolean): string {
  const significant = precision === 0 ? 1 : precision;
  const { exponent } = scientificParts(value, significant);
  let text: string;
  if (exponent < -4 || exponent >= significant) {
    text = formatScientific(value, significant - 1, alternate);
    if (!alternate) text = text.replace(/\.?0+e/, 'e');
  } else {
    text = formatFixed(value, significant - 1 - exponent);
    if (alternate && !text.includes('.')) text += '.';
    if (!alternate && text.includes('.')) text = text.replace(/\.?0+$/, '');
  }
  return text;
}

/** `%a` of a finite non-negative double, without its sign: macOS's form, `0x1.8p+1`, with the precision if given. */
// code-gauge-allow functionCognitiveComplexity -- Keep normalization, discarded-digit rounding, and exponent formatting together as one hexadecimal conversion.
// code-gauge-allow functionNcss -- Keep normalization, discarded-digit rounding, and exponent formatting together as one hexadecimal conversion.
export function formatHex(value: number, precision: number | undefined, alternate: boolean): string {
  if (value === 0) {
    const fraction = precision ? `.${'0'.repeat(precision)}` : alternate ? '.' : '';
    return `0x0${fraction}p+0`;
  }
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  let biasedExponent = Number((bits >> 52n) & 0x7_ffn);
  let mantissa = bits & ((1n << 52n) - 1n);
  // macOS normalizes subnormal numbers so that they start with 1, as normal ones do.
  if (biasedExponent === 0) {
    let shift = 0;
    while ((mantissa & (1n << 52n)) === 0n) {
      mantissa <<= 1n;
      shift++;
    }
    mantissa &= (1n << 52n) - 1n;
    biasedExponent = 1 - shift;
  }
  let exponent = biasedExponent - 1023;
  let lead = 1n;
  let hex = mantissa.toString(16).padStart(13, '0');
  if (precision !== undefined && precision < 13) {
    const dropBits = BigInt((13 - precision) * 4);
    const full = (lead << 52n) | mantissa;
    const kept = full >> dropBits;
    const dropped = full & ((1n << dropBits) - 1n);
    const first = Number(dropped >> (dropBits - 4n));
    const next = dropBits >= 8n ? Number((dropped >> (dropBits - 8n)) & 15n) : 0;
    // Apple's __hdtoa uses the first discarded digit and the low bit of the next, ignoring later digits.
    // https://github.com/apple-oss-distributions/Libc/blob/main/gdtoa/FreeBSD/_hdtoa.c
    const rounded = kept + (first > 8 || (first === 8 && (next & 1) !== 0) ? 1n : 0n);
    const fractionBits = BigInt(precision * 4);
    lead = rounded >> fractionBits;
    hex = precision > 0 ? (rounded & ((1n << fractionBits) - 1n)).toString(16).padStart(precision, '0') : '';
  } else if (precision === undefined) {
    hex = hex.replace(/0+$/, '');
  } else {
    hex = hex.padEnd(precision, '0');
  }
  const point = hex.length > 0 || alternate ? '.' : '';
  return `0x${lead.toString(16)}${point}${hex}p${exponent < 0 ? '-' : '+'}${Math.abs(exponent)}`;
}

/** A `printf` conversion of a floating-point value: its flags, width, precision, and letter (`f`, `E`, `g`, `a`...). */
export interface FloatSpecification {
  flags: string;
  width?: number;
  precision?: number;
  conversion: string;
}

/**
 * Formats a floating-point conversion as macOS's `printf` does, with its sign and zero padding but not the spaces
 * that pad it to its width, which callers add.
 */
// code-gauge-allow functionCognitiveComplexity -- Format variants share sign, alternate-form, case, and padding rules; retain that coordination together.
// code-gauge-allow functionNcss -- Format variants share sign, alternate-form, case, and padding rules; retain that coordination together.
export function formatFloatField(spec: FloatSpecification, value: number): string {
  const { conversion } = spec;
  const upper = conversion === conversion.toUpperCase();
  const negative = value < 0 || Object.is(value, -0);
  const sign = negative ? '-' : signOf(spec.flags);
  const magnitude = Math.abs(value);
  const alternate = spec.flags.includes('#');
  if (!Number.isFinite(magnitude)) {
    const text = Number.isNaN(magnitude) ? 'nan' : 'inf';
    // macOS prints no sign for a NaN.
    const shownSign = Number.isNaN(magnitude) ? '' : sign;
    return shownSign + (upper ? text.toUpperCase() : text);
  }
  let body: string;
  switch (conversion.toLowerCase()) {
    case 'f': {
      body = formatFixed(magnitude, spec.precision ?? 6);
      if (alternate && !body.includes('.')) body += '.';
      break;
    }
    case 'e': {
      body = formatScientific(magnitude, spec.precision ?? 6, alternate);
      break;
    }
    case 'g': {
      body = formatGeneral(magnitude, spec.precision ?? 6, alternate);
      break;
    }
    default: {
      body = formatHex(magnitude, spec.precision, alternate);
      break;
    }
  }
  if (upper) body = body.toUpperCase();
  const width = spec.width ?? 0;
  if (spec.flags.includes('0') && !spec.flags.includes('-')) {
    if (conversion.toLowerCase() === 'a') {
      const prefix = body.slice(0, 2);
      return sign + prefix + body.slice(2).padStart(width - sign.length - 2, '0');
    }
    return sign + body.padStart(width - sign.length, '0');
  }
  return sign + body;
}

/** The sign a non-negative value shows with the `+` or space flag. */
function signOf(flags: string): string {
  if (flags.includes('+')) return '+';
  if (flags.includes(' ')) return ' ';
  return '';
}

/** Pads a byte-valued `printf` field (`%s`, `%c`) to `spec.width`, zero-filling on `0` without `-` when allowed. */
export function padPrintfBytes(
  bytes: ArrayLike<number>,
  spec: { flags: string; width?: number | undefined },
  zeroAllowed = true
): Uint8Array {
  const width = spec.width ?? 0;
  const padding = Math.max(width - bytes.length, 0);
  const leftAlign = spec.flags.includes('-');
  const result = new Uint8Array(bytes.length + padding).fill(
    zeroAllowed && !leftAlign && spec.flags.includes('0') ? 0x30 : 0x20
  );
  result.set(bytes, leftAlign ? 0 : padding);
  return result;
}
