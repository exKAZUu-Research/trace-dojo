import { getBrowserProblemRunner } from '../browserProblemRunner';
import type { CourseLanguage } from '../courses/manifest';
import type { ChallengeTarget } from '../generation/types';
import { type FillInBlankVerdict, gradeFillInBlankCode } from './grade';

/**
 * Grades a learner's program in the interpreter worker and reports the verdict to the server, which stores it.
 *
 * @param report Not called for an answer that could not be graded, which leaves nothing to store.
 */
export async function gradeInBrowser(
  problem: ChallengeTarget,
  code: string,
  language: CourseLanguage,
  report: (status: 'correct' | 'incorrect') => Promise<unknown>
): Promise<FillInBlankVerdict> {
  const verdict = await gradeFillInBlankCode(getBrowserProblemRunner(), problem, code, language);
  if (verdict.status !== 'ungradable') await report(verdict.status);
  return verdict;
}
