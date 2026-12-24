import { defineRelations, sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const createdAt = () =>
  integer({ mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`)
    .$defaultFn(() => new Date());
const updatedAt = () =>
  integer({ mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date());

export const users = sqliteTable(
  'User',
  {
    id: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    displayName: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.id] })]
);

export const problemSessions = sqliteTable(
  'ProblemSession',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    courseId: text().notNull(),
    lectureId: text().notNull(),
    problemId: text().notNull(),
    problemVariablesSeed: text().notNull(),
    generatedProblem: text(),
    problemType: text().notNull(),
    traceItemIndex: integer().notNull(),
    elapsedMilliseconds: integer().notNull().default(0),
    completedAt: integer({ mode: 'timestamp_ms' }),
  },
  (table) => [
    index('ProblemSession_userId_courseId_lectureId_problemId_completedAt_idx').on(
      table.userId,
      table.courseId,
      table.lectureId,
      table.problemId,
      table.completedAt
    ),
  ]
);

export const problemSubmissions = sqliteTable(
  'ProblemSubmission',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    createdAt: createdAt(),
    sessionId: integer()
      .notNull()
      .references(() => problemSessions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    problemType: text().notNull(),
    traceItemIndex: integer().notNull(),
    elapsedMilliseconds: integer().notNull(),
    isCorrect: integer({ mode: 'boolean' }).notNull(),
    answers: text(),
    code: text(),
    gradingStage: integer(),
  },
  (table) => [index('ProblemSubmission_sessionId_idx').on(table.sessionId)]
);

export const exerciseSessions = sqliteTable(
  'ExerciseSession',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    createdAt: createdAt(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    courseId: text().notNull(),
    lectureId: text().notNull(),
    learningMode: text().notNull(),
    problemFormat: text().notNull(),
    problemId: text().notNull(),
    seed: text().notNull(),
    generatedProblem: text(),
    problemType: text().notNull(),
    traceItemIndex: integer().notNull(),
    completedAt: integer({ mode: 'timestamp_ms' }),
    endedAt: integer({ mode: 'timestamp_ms' }),
  },
  (table) => [
    index('ExerciseSession_user_lecture_mode_created_idx').on(
      table.userId,
      table.courseId,
      table.lectureId,
      table.learningMode,
      table.createdAt
    ),
  ]
);

export const exerciseSubmissions = sqliteTable(
  'ExerciseSubmission',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    createdAt: createdAt(),
    sessionId: integer()
      .notNull()
      .references(() => exerciseSessions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    answers: text(),
    code: text(),
    status: text().notNull(),
    gradingStage: integer(),
    problemType: text(),
    traceItemIndex: integer(),
    requestId: text(),
  },
  (table) => [
    index('ExerciseSubmission_sessionId_idx').on(table.sessionId),
    uniqueIndex('ExerciseSubmission_sessionId_requestId_unique')
      .on(table.sessionId, table.requestId)
      .where(sql`${table.requestId} IS NOT NULL`),
  ]
);

/** A submission to a problem of an SQL problem set, which the browser grades and reports. */
export const sqlSubmissions = sqliteTable(
  'SqlSubmission',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    createdAt: createdAt(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    problemSetId: text().notNull(),
    problemId: text().notNull(),
    /** `answer` for the usual way to answer, `step` for a step of step mode. */
    mode: text().notNull(),
    stepIndex: integer(),
    /** The clause of the step, after the query it belongs to and a dot when it is not the outer SELECT's, as `with.where`. */
    stepClause: text(),
    /** The SQL that learners wrote or assembled, or that gives the table they chose; absent for a step of choosing. */
    answer: text(),
    /** `correct`, `incorrect`, or `incorrectOnHidden` for SQL that only the shown tables pass. */
    verdict: text().notNull(),
    /** Whether the submission finished the problem: a correct answer, or the correct last step. */
    solvesProblem: integer({ mode: 'boolean' }).notNull(),
  },
  (table) => [
    index('SqlSubmission_userId_problemSetId_solvesProblem_idx').on(
      table.userId,
      table.problemSetId,
      table.solvesProblem
    ),
  ]
);

export const relations = defineRelations(
  { users, problemSessions, problemSubmissions, exerciseSessions, exerciseSubmissions, sqlSubmissions },
  (r) => ({
    users: {
      problemSessions: r.many.problemSessions({ from: r.users.id, to: r.problemSessions.userId }),
      exerciseSessions: r.many.exerciseSessions({ from: r.users.id, to: r.exerciseSessions.userId }),
      sqlSubmissions: r.many.sqlSubmissions({ from: r.users.id, to: r.sqlSubmissions.userId }),
    },
    sqlSubmissions: {
      user: r.one.users({ from: r.sqlSubmissions.userId, to: r.users.id, optional: false }),
    },
    problemSessions: {
      user: r.one.users({ from: r.problemSessions.userId, to: r.users.id, optional: false }),
      submissions: r.many.problemSubmissions({ from: r.problemSessions.id, to: r.problemSubmissions.sessionId }),
    },
    problemSubmissions: {
      session: r.one.problemSessions({
        from: r.problemSubmissions.sessionId,
        to: r.problemSessions.id,
        optional: false,
      }),
    },
    exerciseSessions: {
      user: r.one.users({ from: r.exerciseSessions.userId, to: r.users.id, optional: false }),
      submissions: r.many.exerciseSubmissions({ from: r.exerciseSessions.id, to: r.exerciseSubmissions.sessionId }),
    },
    exerciseSubmissions: {
      session: r.one.exerciseSessions({
        from: r.exerciseSubmissions.sessionId,
        to: r.exerciseSessions.id,
        optional: false,
      }),
    },
  })
);

export type ProblemSession = typeof problemSessions.$inferSelect;

export type ProblemSubmission = typeof problemSubmissions.$inferSelect;
export type ExerciseSession = typeof exerciseSessions.$inferSelect;
