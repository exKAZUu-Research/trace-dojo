export function countOneBits32(value: number): number {
  return (value >>> 0).toString(2).replaceAll('0', '').length;
}

export function countTrailingZeroBits32(value: number): number {
  return value === 0 ? 32 : 31 - Math.clz32(value & -value);
}
