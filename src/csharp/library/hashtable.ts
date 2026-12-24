/** The divisor that .NET's `HashHelpers.GetPrime` skips a candidate of when it divides the candidate less one. */
const HASH_PRIME = 101;

/**
 * The primes that .NET's `HashHelpers.GetPrime` takes a table size from, each roughly 1.2 times the last, before it
 * searches for one above them.
 */
const PRIMES = [
  3, 7, 11, 17, 23, 29, 37, 47, 59, 71, 89, 107, 131, 163, 197, 239, 293, 353, 431, 521, 631, 761, 919, 1103, 1327,
  1597, 1931, 2333, 2801, 3371, 4049, 4861, 5839, 7013, 8419, 10_103, 12_143, 14_591, 17_519, 21_023, 25_229, 30_293,
  36_353, 43_627, 52_361, 62_851, 75_431, 90_523, 108_631, 130_363, 156_437, 187_751, 225_307, 270_371, 324_449,
  389_357, 467_237, 560_689, 672_827, 807_403, 968_897, 1_162_687, 1_395_263, 1_674_319, 2_009_191, 2_411_033,
  2_893_249, 3_471_899, 4_166_287, 4_999_559, 5_999_471, 7_199_369,
];

/** .NET's `HashHelpers.ExpandPrime`: the table size past twice the old one. */
export function expandedPrime(oldSize: number): number {
  return primeAtLeast(2 * oldSize);
}

/** .NET's `HashHelpers.GetPrime`: a listed prime, or else the first prime above whose predecessor 101 does not divide. */
export function primeAtLeast(min: number): number {
  const listed = PRIMES.find((prime) => prime >= min);
  if (listed !== undefined) return listed;
  for (let candidate = min | 1; candidate < 2_147_483_647; candidate += 2)
    if (isPrime(candidate) && (candidate - 1) % HASH_PRIME !== 0) return candidate;
  return min;
}

function isPrime(candidate: number): boolean {
  const limit = Math.sqrt(candidate);
  for (let divisor = 3; divisor <= limit; divisor += 2) if (candidate % divisor === 0) return false;
  return true;
}
