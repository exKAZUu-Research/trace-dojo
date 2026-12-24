import type { SqlLesson } from './lesson';
import type { SqlProblem } from './types';

/** The problems of one DBMS, one lesson for each コマ, in the order that beginners learn SQL. */
export interface SqlProblemSet {
  /** What submissions are recorded under. */
  id: string;
  title: string;
  /** The URL path of its list, under which each problem has its page. */
  path: string;
  lessons: SqlLesson[];
}

/** A problem of a problem set, with the number of its lesson and the problems before and after it. */
export interface LocatedSqlProblem {
  lessonNumber: number;
  problem: SqlProblem;
  previous?: SqlProblem;
  next?: SqlProblem;
}

/** Every problem of a problem set in order, with the number of its lesson, counted from 1. */
export function numberedProblems({ lessons }: SqlProblemSet): { lessonNumber: number; problem: SqlProblem }[] {
  return lessons.flatMap((lesson, index) => lesson.problems.map((problem) => ({ lessonNumber: index + 1, problem })));
}

export function locateProblem(problemSet: SqlProblemSet, problemId: string): LocatedSqlProblem | undefined {
  const problems = numberedProblems(problemSet);
  const index = problems.findIndex(({ problem }) => problem.id === problemId);
  if (index === -1) return undefined;
  return { ...problems[index], previous: problems[index - 1]?.problem, next: problems[index + 1]?.problem };
}
