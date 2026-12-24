import type { Candidate } from './types';

/** Merge by source range, not spelling or selector. Contained ranges remain separate. Sorting makes selector order irrelevant. */
export function uniqueCandidates(candidates: readonly Candidate[]): Candidate[] {
  const ranges = new Map<string, Candidate>();
  for (const candidate of candidates) {
    if (candidate.start >= candidate.end) continue;
    const key = `${candidate.start}:${candidate.end}`;
    const prior = ranges.get(key);
    ranges.set(key, {
      start: candidate.start,
      end: candidate.end,
      replacements: [...new Set([...(prior?.replacements ?? []), ...candidate.replacements])].toSorted(),
    });
  }
  return [...ranges.values()].toSorted((a, b) => a.start - b.start || a.end - b.end);
}

/** The range without its surrounding blanks, and without the semicolon ending a statement when `semicolon` is set. */
export function trimmedRange(
  source: string,
  start: number,
  end: number,
  semicolon: boolean
): { start: number; end: number } {
  while (start < end && /\s/.test(source[start])) start++;
  while (end > start && /\s/.test(source[end - 1])) end--;
  if (semicolon && source[end - 1] === ';') end--;
  return { start, end };
}
