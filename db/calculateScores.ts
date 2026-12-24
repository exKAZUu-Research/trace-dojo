/**
 * 1. Update `deadLines`.
 * 2. `WB_ENV=production bun run db-restore`.
 * 3. On the LMS grade management page, press `CSVエクスポート` to download the grade CSV,
 *    and press `CSVインポート` -> `雛形ダウンロード` to download the template CSV.
 * 4. `bun run calculate-score -- <template CSV> <grade CSV>`
 *    (runs against `drizzle/restored.sqlite3` with the production profile and writes `grading.csv`).
 * 5. Load `grading.csv` via `CSVインポート`, then press `成績を確定` without pressing `集計点を最終点に適用`.
 * */

import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';

import SuperTokensNode from 'supertokens-node';

import { ensureSuperTokensInit } from '@/infrastructures/supertokens/backendConfig';
import { getLearningPeriodFilter } from '@/learningPeriod';
import { courseIdToLectureIndexToProblemIds } from '@/problems/problemData';

import { db } from '../src/infrastructures/database';
import { loadRoster, normalizeStudentId, readCsvFile, studentIdColumn, writeCsvFile } from './scoreCsv';
import type { CsvFormat, Roster } from './scoreCsv';

const gradingCsvPath = 'grading.csv';
const previousGradingCsvPath = 'grading.previous.csv';
const temporaryGradingCsvPath = 'grading.tmp.csv';
const scoreColumn = '単位認定試験_最終点';

const deadLines = {
  tuBeginner1: [
    new Date('2026-10-29T11:59:59+09:00'), // 1st: 10/29
    new Date('2026-10-29T11:59:59+09:00'), // 2nd: 10/29
    new Date('2026-11-05T11:59:59+09:00'), // 3rd: 11/5
    new Date('2026-11-05T11:59:59+09:00'), // 4th: 11/5
    new Date('2026-11-05T11:59:59+09:00'), // 5th: 11/5
    new Date('2026-11-12T11:59:59+09:00'), // 6th: 11/12
    new Date('2026-11-19T11:59:59+09:00'), // 7th: 11/19
    new Date('2026-11-26T11:59:59+09:00'), // 8th: 11/26
    new Date('2026-12-10T11:59:59+09:00'), // final deadline: 12/10
  ],
  tuBeginner2: [
    new Date('2027-01-14T11:59:59+09:00'), // 1st: 1/14
    new Date('2027-01-14T11:59:59+09:00'), // 2nd: 1/14
    new Date('2027-01-21T11:59:59+09:00'), // 3rd: 1/21
    new Date('2027-01-21T11:59:59+09:00'), // 4th: 1/21
    new Date('2027-01-28T11:59:59+09:00'), // 5th: 1/28
    new Date('2027-02-04T11:59:59+09:00'), // 6th: 2/4
    new Date('2027-02-11T11:59:59+09:00'), // 7th: 2/11
    new Date('2027-02-18T11:59:59+09:00'), // 8th: 2/18
    new Date('2027-03-04T11:59:59+09:00'), // final deadline: 3/4
  ],
};

type CourseId = keyof typeof deadLines;

interface StudentScore {
  score: number;
  solvedProblems: number;
}

async function main(): Promise<void> {
  const [templateCsvPath, rosterCsvPath] = process.argv.slice(2);
  if (!templateCsvPath || !rosterCsvPath) {
    throw new Error('Usage: bun run calculate-score <template CSV> <grade CSV>');
  }

  const template = readCsvFile(templateCsvPath);
  const roster = loadRoster(rosterCsvPath);
  const columns = validateTemplateColumns(template.rows[0] ?? [], roster);
  console.info(`Loaded student IDs from ${rosterCsvPath}:`, roster.size);

  const courseId = selectFinishedCourseId(new Date());
  console.info('Scoring course:', courseId);
  const scores = await scoreRosterStudents(courseId, roster);

  const rows = [...roster].map(([studentId, record]) => {
    const score = scores.get(studentId) ?? { score: 0, solvedProblems: 0 };
    if (!scores.has(studentId)) console.warn(`No user matched ${studentId}; writing a zero score`);
    const shouldWarn = score.score < 60;
    console.log(
      `${shouldWarn ? '!!! ' : ''}${studentId},${score.score}: ${score.solvedProblems} problems solved${shouldWarn ? ' !!!' : ''}`
    );
    return columns.map((column) =>
      column === studentIdColumn ? studentId : column === scoreColumn ? String(score.score) : (record.get(column) ?? '')
    );
  });

  writeGradingCsv([columns, ...rows], template.format);
  console.info(`Wrote ${gradingCsvPath} (${template.format.encoding})`);
}

function validateTemplateColumns(header: string[], roster: Roster): string[] {
  const columns = header.map((column) => column.trim());
  const rosterColumns = new Set(roster.values().next().value?.keys());
  for (const column of [studentIdColumn, scoreColumn]) {
    if (!columns.includes(column)) throw new Error(`No ${column} column found in the template`);
  }
  const missingColumns = columns.filter((column) => column !== scoreColumn && !rosterColumns.has(column));
  if (missingColumns.length > 0) {
    throw new Error(`Template columns missing from the grade CSV: ${missingColumns.join(', ')}`);
  }
  return columns;
}

function selectFinishedCourseId(now: Date): CourseId {
  const finishedCourseIds = (Object.keys(deadLines) as CourseId[])
    .filter((courseId) => finalDeadlineOf(courseId) <= now)
    .toSorted((a, b) => finalDeadlineOf(b).getTime() - finalDeadlineOf(a).getTime());
  const courseId = finishedCourseIds[0];
  if (!courseId) throw new Error('No course has passed its final deadline; update deadLines');
  return courseId;
}

async function scoreRosterStudents(courseId: CourseId, roster: Roster): Promise<Map<string, StudentScore>> {
  ensureSuperTokensInit();
  const periodFilter = getLearningPeriodFilter(courseId, deadLines[courseId][0]);
  const users = await db.query.users.findMany({
    where: { problemSessions: { courseId, ...periodFilter } },
  });
  console.info('Fetched users with course activity:', users.length);

  const scores = new Map<string, StudentScore>();
  const ambiguousStudentIds = new Set<string>();
  const unexpectedActiveStudentIds = new Set<string>();
  for (const user of users) {
    const email = await resolveUserEmail(user.id);
    const studentId = normalizeStudentId(email.split('@')[0]);
    if (!email.toLowerCase().endsWith('@s.internet.ac.jp')) {
      if (roster.has(studentId)) ambiguousStudentIds.add(studentId);
      console.warn(`Skipping course-active user ${user.id} with unsupported email domain: ${email}`);
    } else if (roster.has(studentId)) {
      scores.set(studentId, await scoreUser(courseId, user.id, periodFilter));
    } else {
      unexpectedActiveStudentIds.add(studentId);
      console.warn(`Skipping course-active student ID not found in the roster: ${studentId}`);
    }
  }

  const unmatchedStudentIds = [...roster.keys()].filter((studentId) => !scores.has(studentId));
  if (ambiguousStudentIds.size > 0) {
    throw new Error(
      `Cannot safely score roster IDs with course activity under unsupported email domains: ${[...ambiguousStudentIds].join(', ')}`
    );
  }
  if (unexpectedActiveStudentIds.size > 0 && unmatchedStudentIds.length > 0) {
    throw new Error(
      `Cannot safely match course-active student IDs outside the roster (${[...unexpectedActiveStudentIds].join(', ')}) while roster IDs lack activity (${unmatchedStudentIds.join(', ')})`
    );
  }
  if (scores.size === 0) {
    throw new Error('No users with course activity matched student IDs from the grade CSV');
  }
  return scores;
}

async function resolveUserEmail(userId: string): Promise<string> {
  let superTokensUser;
  try {
    superTokensUser = await SuperTokensNode.getUser(userId);
  } catch (error) {
    throw new Error(`Failed to get email for user ${userId}`, { cause: error });
  }

  const email = superTokensUser?.emails[0];
  if (!email) {
    throw new Error(`No email found for user ${userId}`);
  }
  return email;
}

async function scoreUser(
  courseId: CourseId,
  userId: string,
  periodFilter: ReturnType<typeof getLearningPeriodFilter>
): Promise<StudentScore> {
  const finalDeadline = finalDeadlineOf(courseId);
  let totalScore = 0;
  let solvedProblems = 0;
  for (const [lectureIndex, problemIds] of courseIdToLectureIndexToProblemIds[courseId].entries()) {
    const maxProblemScore = 10 / problemIds.length; // Each lesson has 10 points max
    const lectureDeadline = deadLines[courseId][lectureIndex];

    for (const problemId of problemIds) {
      const session = await db.query.problemSessions.findFirst({
        where: { ...periodFilter, courseId, problemId, userId, completedAt: { isNotNull: true } },
        orderBy: { completedAt: 'asc' },
        with: { submissions: { columns: { isCorrect: true } } },
        columns: { completedAt: true },
      });
      const completedAt = session?.completedAt;
      if (!completedAt || completedAt > finalDeadline) continue;

      const incorrectSubmissions = session.submissions.filter((s) => !s.isCorrect).length;
      let penaltyPercentage = Math.min(30, incorrectSubmissions); // Max 30% reduction
      if (lectureDeadline && completedAt > lectureDeadline) {
        const delayRatio =
          (completedAt.getTime() - lectureDeadline.getTime()) / (finalDeadline.getTime() - lectureDeadline.getTime());
        penaltyPercentage += Math.min(30, 30 * delayRatio); // Max 30% reduction, proportional to delay
      }

      totalScore += (maxProblemScore * (100 - penaltyPercentage)) / 100;
      solvedProblems++;
    }
  }
  return { score: Math.round((totalScore / 80) * 100), solvedProblems };
}

function finalDeadlineOf(courseId: CourseId): Date {
  const finalDeadline = deadLines[courseId].at(-1);
  if (!finalDeadline) throw new Error(`No deadlines for ${courseId}`);
  return finalDeadline;
}

function writeGradingCsv(rows: string[][], format: CsvFormat): void {
  try {
    writeCsvFile(temporaryGradingCsvPath, rows, format);
    if (existsSync(gradingCsvPath)) copyFileSync(gradingCsvPath, previousGradingCsvPath);
    renameSync(temporaryGradingCsvPath, gradingCsvPath);
  } finally {
    rmSync(temporaryGradingCsvPath, { force: true });
  }
}

// eslint-disable-next-line unicorn/prefer-top-level-await
void (async () => {
  try {
    await main();
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
})();
