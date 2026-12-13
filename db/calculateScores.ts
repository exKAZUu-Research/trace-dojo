/**
 * 1. `WB_ENV=production bun run db-restore`.
 * 2. Update `deadLines`.
 * 3. Update `header` via `CSVインポート` -> `雛形ダウンロード`.
 * 4. Put the `CSVエクスポート` result at `students.csv`, or set `STUDENTS_CSV_PATH` to another path.
 * 5. `bun run calculate-score` (runs against `drizzle/restored.sqlite3` with the production profile).
 * */

import { copyFileSync, existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';

import SuperTokensNode from 'supertokens-node';

import { ensureSuperTokensInit } from '@/infrastructures/supertokens/backendConfig';
import { getLearningPeriodFilter } from '@/learningPeriod';
import { courseIdToLectureIndexToProblemIds } from '@/problems/problemData';

import { db } from '../src/infrastructures/database';
import { loadValidStudentIds } from './loadValidStudentIds';

const defaultValidStudentIdsCsvPath = 'students.csv';
const gradingCsvPath = 'grading.csv';
const previousGradingCsvPath = 'grading.previous.csv';
const temporaryGradingCsvPath = 'grading.tmp.csv';

// 「雛形ダウンロード」を押して、最新のヘッダーを反映させること。
const header =
  '管理ID,単位認定試験_最終点,小テスト_最終点,ディスカッション_最終点,レポート_最終点,英語_最終点,相互評価_最終点,プログラミング_最終点,LTI_最終点,その他1_最終点,その他2_最終点,その他3_最終点,その他4_最終点,その他5_最終点,備考\n';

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

interface ScoreRecord {
  shouldWarn: boolean;
  studentId: string;
  row: string;
  solvedProblems: number;
}

async function main(): Promise<void> {
  ensureSuperTokensInit();

  const validStudentIdsCsvPath = process.env.STUDENTS_CSV_PATH ?? defaultValidStudentIdsCsvPath;
  const validStudentIds = loadValidStudentIds(validStudentIdsCsvPath);
  console.info(`Loaded valid student IDs from ${validStudentIdsCsvPath}:`, validStudentIds.size);

  const courseId = Object.keys(deadLines)[0] as keyof typeof deadLines;
  const periodFilter = getLearningPeriodFilter();
  const users = await db.query.users.findMany({
    where: { problemSessions: { courseId, ...periodFilter } },
  });
  console.info('Fetched users with course activity:', users.length);
  const finalDeadline = deadLines[courseId][8];

  const records: ScoreRecord[] = [];
  const ambiguousStudentIds = new Set<string>();
  const unexpectedActiveStudentIds = new Set<string>();

  for (const user of users) {
    const email = await resolveUserEmail(user.id);
    const atIndex = email.indexOf('@');
    const studentId = (atIndex > 0 ? email.slice(0, Math.max(0, email.indexOf('@'))) : email).toUpperCase();
    if (!email.toLowerCase().endsWith('@s.internet.ac.jp')) {
      if (validStudentIds.has(studentId)) {
        ambiguousStudentIds.add(studentId);
      }
      console.warn(`Skipping course-active user ${user.id} with unsupported email domain: ${email}`);
      continue;
    }
    if (!validStudentIds.has(studentId)) {
      unexpectedActiveStudentIds.add(studentId);
      console.warn(`Skipping course-active student ID not found in the roster: ${studentId}`);
      continue;
    }

    let totalScore = 0;
    let solvedProblems = 0;
    for (const [lectureIndex, problemIds] of courseIdToLectureIndexToProblemIds[courseId].entries()) {
      const maxProblemScore = 10 / problemIds.length; // Each lesson has 10 points max
      const lectureDeadline = deadLines[courseId][lectureIndex];

      for (const problemId of problemIds) {
        const session = await db.query.problemSessions.findFirst({
          where: {
            ...periodFilter,
            courseId,
            problemId,
            userId: user.id,
            completedAt: { isNotNull: true },
          },
          orderBy: { completedAt: 'asc' },
          with: { submissions: { columns: { isCorrect: true } } },
          columns: {
            completedAt: true,
          },
        });

        if (!session?.completedAt) continue; // No completed session

        const completedAt = session.completedAt;

        // Skip if completed after final deadline
        if (completedAt > finalDeadline) continue;

        let problemScore = maxProblemScore;
        const incorrectSubmissions = session.submissions.filter((s) => !s.isCorrect).length;

        let penaltyPercentage = 0;

        // Penalty for incorrect submissions
        penaltyPercentage += Math.min(30, incorrectSubmissions); // Max 30% reduction

        // Proportional penalty for late submission
        if (completedAt > lectureDeadline && completedAt <= finalDeadline) {
          const totalTimeWindow = finalDeadline.getTime() - lectureDeadline.getTime();
          const submissionDelay = completedAt.getTime() - lectureDeadline.getTime();
          const delayRatio = submissionDelay / totalTimeWindow;
          penaltyPercentage += Math.min(30, 30 * delayRatio); // Max 30% reduction, proportional to delay
        }

        problemScore *= (100 - penaltyPercentage) / 100;
        totalScore += problemScore;
        solvedProblems++;
      }
    }
    totalScore = (totalScore / 80) * 100;

    const roundedScore = Math.round(totalScore);
    const row = createScoreRow(studentId, roundedScore);
    records.push({ shouldWarn: roundedScore < 60, studentId, row, solvedProblems });
    process.stdout.write('.');
  }

  const matchedStudentIds = new Set(records.map(({ studentId }) => studentId));
  const unmatchedStudentIds = [...validStudentIds].filter((studentId) => !matchedStudentIds.has(studentId));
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

  if (records.length === 0) {
    throw new Error(`No users with course activity matched student IDs from ${validStudentIdsCsvPath}`);
  }

  for (const studentId of unmatchedStudentIds) {
    console.warn(`No user matched ${studentId}; writing a zero score`);
    records.push({ shouldWarn: true, studentId, row: createScoreRow(studentId, 0), solvedProblems: 0 });
  }

  console.log(header.trim());

  // Sort records by studentId
  records.sort((a, b) => a.studentId.localeCompare(b.studentId));

  for (const record of records) {
    console.log(
      `${record.shouldWarn ? '!!! ' : ''}${record.row.trim()}: ${record.solvedProblems} problems solved${record.shouldWarn ? ' !!!' : ''}`
    );
  }

  writeGradingCsv(records);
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

function createScoreRow(studentId: string, score: number): string {
  return `${studentId},${score},,,,,,,,,,,,,\n`;
}

function preservePreviousGradingCsv(): void {
  if (existsSync(gradingCsvPath)) {
    copyFileSync(gradingCsvPath, previousGradingCsvPath);
  }
}

function writeGradingCsv(records: ScoreRecord[]): void {
  try {
    writeFileSync(temporaryGradingCsvPath, `${header}${records.map(({ row }) => row).join('')}`);
    preservePreviousGradingCsv();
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
