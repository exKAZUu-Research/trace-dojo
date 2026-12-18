import { SqlDecimal } from '../values';

/** PostgreSQL's `numeric` keeps at least 16 significant digits in a quotient (`NUMERIC_MIN_SIG_DIGITS`). */
const MIN_SIGNIFICANT_DIGITS = 16;
/** `numeric` stores digits in groups of four (`NBASE` 10000), which the scale of a quotient counts in. */
const GROUP_DIGITS = 4;

/**
 * Divides as PostgreSQL's `numeric` does: to the scale that `select_div_scale` picks from the operands' leading digit
 * groups and display scales, rounding half away from zero.
 */
export function divideNumeric(dividend: SqlDecimal, divisor: SqlDecimal, scales: readonly number[]): SqlDecimal {
  const [weight1, first1] = leadingGroup(dividend);
  const [weight2, first2] = leadingGroup(divisor);
  let quotientWeight = weight1 - weight2;
  if (first1 <= first2) quotientWeight--;
  const scale = Math.min(Math.max(MIN_SIGNIFICANT_DIGITS - quotientWeight * GROUP_DIGITS, ...scales, 0), 1000);
  const precise = SqlDecimal.clone({ precision: 1000 });
  return new SqlDecimal(
    new precise(dividend.toString())
      .dividedBy(divisor.toString())
      .toDecimalPlaces(scale, SqlDecimal.ROUND_HALF_UP)
      .toString()
  );
}

/** The weight (in groups of four digits from the point) and the value of a number's first non-zero digit group. */
function leadingGroup(value: SqlDecimal): [number, number] {
  if (value.isZero()) return [0, 0];
  const absolute = value.abs();
  const weight = Math.floor(absolute.e / GROUP_DIGITS);
  const first = absolute.dividedBy(new SqlDecimal(10_000).pow(weight)).truncated().toNumber();
  return [weight, first];
}
