import type { SqlLesson } from '../lesson';
import type { SqlProblem } from '../types';
import { lesson01 } from './lesson01';
import { lesson02 } from './lesson02';
import { lesson03 } from './lesson03';
import { lesson04 } from './lesson04';
import { lesson05 } from './lesson05';
import { lesson06 } from './lesson06';
import { lesson07 } from './lesson07';
import { lesson08 } from './lesson08';
import { lesson09 } from './lesson09';
import { lesson10 } from './lesson10';
import { lesson11 } from './lesson11';
import { lesson12 } from './lesson12';
import { lesson13 } from './lesson13';
import { lesson14 } from './lesson14';
import { lesson15 } from './lesson15';
import { lesson16 } from './lesson16';

export const POSTGRESQL_PROBLEM_SET_ID = 'postgresql';

/** The problem set of PostgreSQL, one lesson for each コマ, in the order that beginners learn SQL. */
export const postgresqlLessons: SqlLesson[] = [
  lesson01,
  lesson02,
  lesson03,
  lesson04,
  lesson05,
  lesson06,
  lesson07,
  lesson08,
  lesson09,
  lesson10,
  lesson11,
  lesson12,
  lesson13,
  lesson14,
  lesson15,
  lesson16,
];

/** Every problem of the problem set in order, with the number of its lesson, counted from 1. */
export const postgresqlProblems: { lessonNumber: number; problem: SqlProblem }[] = postgresqlLessons.flatMap(
  (lesson, index) => lesson.problems.map((problem) => ({ lessonNumber: index + 1, problem }))
);
