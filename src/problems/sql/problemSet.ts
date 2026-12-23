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

/** Every problem of a problem set in order, with the number of its lesson, counted from 1. */
export function numberedProblems({ lessons }: SqlProblemSet): { lessonNumber: number; problem: SqlProblem }[] {
  return lessons.flatMap((lesson, index) => lesson.problems.map((problem) => ({ lessonNumber: index + 1, problem })));
}
