import type { DatabaseSync } from 'node:sqlite';

import { z } from 'zod';

import { generatedProblemSchema } from '../../src/problems/generation/snapshot';

const eligibility = `learningMode='challenge' AND problemFormat IN ('fillInBlank','bugFix')
  AND completedAt IS NULL AND endedAt IS NULL AND generatedProblem IS NULL`;
const rowSchema = z.object({
  id: z.number(),
  createdAt: z.number(),
  userId: z.string(),
  courseId: z.string(),
  lectureId: z.string(),
  problemId: z.string(),
  seed: z.string(),
  problemFormat: z.enum(['fillInBlank', 'bugFix']),
  problemType: z.string(),
  traceItemIndex: z.number(),
});
type Row = z.infer<typeof rowSchema>;
export type ReplayInput = Pick<Row, 'id' | 'problemId' | 'problemFormat' | 'seed'>;
interface Outcome {
  id: number;
  status: 'restorable' | 'restored' | 'unresolved' | 'conflict';
}

export async function restoreSessions(
  db: DatabaseSync,
  window: { from: number; until: number },
  apply: boolean,
  replay: (rows: ReplayInput[]) => unknown[] | Promise<unknown[]>
): Promise<Outcome[]> {
  const select = db.prepare(
    `SELECT * FROM ExerciseSession WHERE ${eligibility} AND createdAt>=? AND createdAt<? AND id>? ORDER BY id LIMIT 100`
  );
  const update = apply
    ? db.prepare(
        `UPDATE ExerciseSession SET generatedProblem=? WHERE ${eligibility} AND id=? AND createdAt=? AND userId=? AND courseId=? AND lectureId=? AND problemId=? AND seed=? AND problemFormat=? AND problemType=? AND traceItemIndex=?`
      )
    : undefined;
  const outcomes: Outcome[] = [];
  let cursor = 0;
  for (;;) {
    const rows = rowSchema.array().parse(select.all(window.from, window.until, cursor));
    if (rows.length === 0) return outcomes;
    const snapshots = await replay(
      rows.map(({ id, problemId, problemFormat, seed }) => ({ id, problemId, problemFormat, seed }))
    );
    if (snapshots.length !== rows.length) throw new Error('Incomplete legacy replay response');
    for (const [index, row] of rows.entries()) {
      const parsed = generatedProblemSchema.safeParse(snapshots[index]);
      let status: Outcome['status'] = 'unresolved';
      if (parsed.success) {
        status = 'restorable';
        if (update)
          status = update.run(
            JSON.stringify(parsed.data),
            row.id,
            row.createdAt,
            row.userId,
            row.courseId,
            row.lectureId,
            row.problemId,
            row.seed,
            row.problemFormat,
            row.problemType,
            row.traceItemIndex
          ).changes
            ? 'restored'
            : 'conflict';
      }
      outcomes.push({ id: row.id, status });
    }
    cursor = rows.at(-1)!.id;
  }
}
