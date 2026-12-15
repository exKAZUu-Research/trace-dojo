import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { users } from '../../db/schema';
import type { db as databaseClient } from '../../src/infrastructures/database';
import type { BackendRouter } from '../../src/infrastructures/trpcBackend/routers';
import type { CourseManifest } from '../../src/problems/courses/manifest';
import type * as Registry from '../../src/problems/courses/registeredCourses';

vi.mock('../../src/utils/sessionOnNode', () => ({
  getSessionOnNode: async () => ({ superTokensUserId: 'student' }),
}));

const exercise = z.object({ sessionId: z.number(), problemId: z.string(), programTemplate: z.string() });
const university = { courseId: 'tuBeginner1', lectureId: 'first' };
const checking = { courseId: 'test', lectureId: 'first' };
const regular = { problemFormat: 'regular', tracesInBrowser: true } as const;
let directory: string;
let db: typeof databaseClient | undefined;

beforeEach(() => {
  mkdirSync('.tmp', { recursive: true });
  directory = mkdtempSync(resolve('.tmp/regular-restart-'));
  vi.stubEnv('DATABASE_URL', `file:${directory}/sessions.sqlite3`);
  vi.stubEnv('NEXT_PUBLIC_COURSE_ID_TO_LECTURE_IDS_JSON', JSON.stringify({ tuBeginner1: ['first'], test: ['first'] }));
});

afterEach(() => {
  db?.$client.close();
  db = undefined;
  vi.doUnmock('../../src/problems/courses/registeredCourses');
  vi.resetModules();
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

test.each([university, checking])(
  'regular challenge Start follows the resume policy of $courseId',
  async (location) => {
    const input = { ...location, ...regular };
    const caller = await restart(location);
    const first = exercise.parse(await caller.startExercise(input));
    const resumed = await restart(location, first.problemId);
    const next = exercise.parse(await resumed.startExercise(input));
    if (location.courseId === checking.courseId) expect(next).toEqual(first);
    else {
      expect(next.sessionId).not.toBe(first.sessionId);
      expect(next.problemId).not.toBe(first.problemId);
    }
  }
);

test.each(['challenge', 'ordinary'] as const)(
  'an open challenge can still use a withdrawn %s program',
  async (kind) => {
    const caller = await restart(university, undefined, kind);
    const first = exercise.parse(await caller.startExercise({ ...university, ...regular }));
    const resumed = await restart(university, first.problemId);
    await expect(
      resumed.switchRegularExerciseToStep({ ...university, sessionId: first.sessionId })
    ).resolves.toMatchObject({
      sessionId: first.sessionId,
      problemType: 'step',
      traceItemIndex: 1,
    });
    expect(rows()).toMatchObject([{ id: first.sessionId, traceItemIndex: 1 }]);
  }
);

test.each(['practice', 'blank'] as const)(
  'a challenge cannot switch to a %s template after a restart',
  async (kind) => {
    const caller = await restart(university, undefined, kind);
    const first = exercise.parse(await caller.startExercise({ ...university, ...regular }));
    const before = rows();
    const restarting = restart(university, first.problemId, kind);
    if (kind === 'blank') {
      await expect(restarting).rejects.toThrow(`Source contains blanks: ${first.problemId}`);
    } else {
      const resumed = await restarting;
      await expect(
        resumed.switchRegularExerciseToStep({ ...university, sessionId: first.sessionId })
      ).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
    }
    expect(rows()).toEqual(before);
  }
);

function rows(): unknown[] {
  return db!.$client.prepare('SELECT * FROM ExerciseSession').all();
}

async function restart(
  location: typeof university,
  withdrawn?: string,
  kind: 'challenge' | 'ordinary' | 'practice' | 'blank' = 'challenge'
): Promise<ReturnType<BackendRouter['createCaller']>> {
  db?.$client.close();
  vi.resetModules();
  vi.doMock('../../src/problems/courses/registeredCourses', async (original) => {
    const { bindCourses } = await original<typeof Registry>();
    return {
      bindCourses: (...args: Parameters<typeof bindCourses>) =>
        bindCourses(...args).map((course: CourseManifest) => ({
          ...course,
          lectures: course.lectures.map((lecture) => {
            if (course.id !== location.courseId || lecture.id !== location.lectureId) return lecture;
            const choices = lecture.challenge?.regular ?? [];
            const source = kind === 'practice' ? lecture.practice!.regular![0] : lecture.main[0].key;
            const regular = withdrawn
              ? choices.filter((key) => key !== withdrawn)
              : kind === 'challenge'
                ? choices
                : [source];
            const problems =
              withdrawn && kind === 'blank' && Object.hasOwn(lecture.problems, withdrawn)
                ? { ...lecture.problems, [withdrawn]: { title: 'Blank', program: 'int x = @[1]@;' } }
                : lecture.problems;
            return { ...lecture, problems, challenge: { regular } };
          }),
        })),
    };
  });
  ({ db } = await import('../../src/infrastructures/database'));
  if (!withdrawn) {
    migrate(db, { migrationsFolder: 'drizzle' });
    db.insert(users).values({ id: 'student', displayName: 'Student' }).run();
  }
  const { backendRouter } = await import('../../src/infrastructures/trpcBackend/routers');
  return backendRouter.createCaller({
    req: new Request('http://localhost', { headers: { Cookie: 'sAccessToken=test' } }),
    resHeaders: new Headers(),
    info: {} as never,
  });
}
