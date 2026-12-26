import { BaseSequencer, type TestSpecification } from 'vitest/node';

/** The files that take minutes on CI, longest first. */
const SLOW_TEST_FILES = [
  'typescriptCourses',
  'haskellDisplayOutputRegression',
  'browserProblems',
  'rustCourses',
  'haskellTrace',
  'phpExecution',
  'productionWorker',
];

/** Starts the slow files first, since by default a small file that takes long starts last and runs on alone. */
export class SlowFirstSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    // oxlint-disable-next-line unicorn/no-array-sort -- This is the sequencer's method, not that of an array.
    const sorted = await super.sort(files);
    return sorted.toSorted((left, right) => slowRank(left) - slowRank(right));
  }
}

function slowRank({ moduleId }: TestSpecification): number {
  const rank = SLOW_TEST_FILES.findIndex((name) => moduleId.endsWith(`/${name}.test.ts`));
  return rank === -1 ? SLOW_TEST_FILES.length : rank;
}
