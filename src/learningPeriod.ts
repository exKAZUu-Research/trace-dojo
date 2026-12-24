import { coursesById } from './problems/courses/mainEntries';

const learningPeriodStartDates = [
  '2026-04-10T00:00:00+09:00',
  '2026-07-03T00:00:00+09:00',
  '2026-10-02T00:00:00+09:00',
  '2026-12-25T00:00:00+09:00',
] as const;

export function isInLearningPeriod(session: { courseId: string; createdAt: Date }, now = new Date()): boolean {
  const start = getLearningPeriodFilter(session.courseId, now).createdAt?.gte;
  return !start || session.createdAt >= start;
}

export function getLearningPeriodFilter(courseId: string, now = new Date()): { createdAt?: { gte: Date } } {
  if (!coursesById.get(courseId)?.resetsEachTerm) return {};
  const start = learningPeriodStartDates
    .map((date) => new Date(date))
    .filter((date) => date <= now)
    .toSorted((a, b) => b.getTime() - a.getTime())[0];
  return start ? { createdAt: { gte: start } } : {};
}
