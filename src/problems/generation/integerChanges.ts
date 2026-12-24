/** Off-by-one and count mistakes on a small decimal integer; negative results only once arithmetic is learned. */
export function integerChanges(text: string, allowNegative: boolean): string[] {
  if (!/^\d+$/.test(text)) return [];
  const n = Number(text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0 || allowNegative).map(String);
}
