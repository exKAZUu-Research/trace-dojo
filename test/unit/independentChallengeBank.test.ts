import { expect, test } from 'vitest';

import { stripJavaTraceAnnotations } from '../../src/problems/fillInBlank/javaSource';
import { courseIdToLectureIndexToProblemIds } from '../../src/problems/problemData';
import { challengeBases } from '../helpers/courseSources';
import { instantiateProblem } from '../helpers/nodeProblems';

test('all independent regular challenges render bounded traces', async () => {
  expect(challengeBases).toHaveLength(160);
  for (const courseId of ['tuBeginner1', 'tuBeginner2'])
    for (let lectureIndex = 0; lectureIndex < 8; lectureIndex++)
      expect(
        challengeBases.filter((base) => base.courseId === courseId && base.lectureIndex === lectureIndex),
        `${courseId}/${lectureIndex}`
      ).toHaveLength(10);
  const seen = new Set<string>();
  for (const base of challengeBases) {
    expect(seen.has(base.sourceId), base.sourceId).toBe(false);
    seen.add(base.sourceId);
    const problem = await instantiateProblem(base.sourceId, 'regular');
    if (!problem) throw new Error(`Missing regular projection: ${base.sourceId}`);
    expect(problem.uncaughtException, base.sourceId).toBeUndefined();
    expect(problem.traceItems.length - 1, base.sourceId).toBeGreaterThan(0);
    expect(problem.traceItems.length - 1, base.sourceId).toBeLessThanOrEqual(30);
    expect(courseIdToLectureIndexToProblemIds[base.courseId].flat(), base.sourceId).not.toContain(base.sourceId);
  }
});

test('display cleanup preserves Java literals and ordinary comments including marker-like textblock lines', () => {
  const source = String.raw`class Main {
  String quoted = "escaped \" // atomic";
  String text = """
// atomic
""";
  /* // atomic */
  void run() { // atomic
  }
  void note() { // remark stays // atomic
  }
  int x = 1; // atomic explanation stays
}`.replaceAll('\n', '\r\n');
  const expected = String.raw`class Main {
  String quoted = "escaped \" // atomic";
  String text = """
// atomic
""";
  /* // atomic */
  void run() {
  }
  void note() { // remark stays
  }
  int x = 1; // atomic explanation stays
}`.replaceAll('\n', '\r\n');
  expect(stripJavaTraceAnnotations(source)).toBe(expected);
});
