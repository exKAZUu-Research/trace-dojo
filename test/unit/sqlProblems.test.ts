import { describe, expect, test } from 'vitest';

import { sqlProblems } from '../../src/problems/sql/definitions';
import { outcomesMatch } from '../../src/problems/sql/outcome';
import { postgresqlProblems } from '../../src/problems/sql/postgresql/lessons';
import { type ExecuteSql, prepareChoices, prepareDatasets } from '../../src/problems/sql/run';
import { loadSqlInterpreter } from '../../src/sql/dialects';

// Problem authors only see a broken definition when its page fails to prepare, so every definition is run here.
const MIN_CHOICES = 3;

const execute: ExecuteSql = async (dialect, setups, query) => {
  const interpreter = await loadSqlInterpreter(dialect);
  const prepared = interpreter.prepare(query);
  return setups.map((setup) => prepared.run(setup));
};

const problems = [...sqlProblems, ...postgresqlProblems.map(({ problem }) => problem)];

test('gives every problem set problem its own URL', () => {
  const ids = postgresqlProblems.map(({ problem }) => problem.id);
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
});

describe.each(problems.map((problem) => [problem.id, problem] as const))('%s', (_, problem) => {
  test('runs its SQL on every dataset, each giving a different target', async () => {
    const datasets = await prepareDatasets(execute, problem);
    for (const [index, dataset] of datasets.entries()) {
      for (const other of datasets.slice(index + 1)) expect(outcomesMatch(dataset.target, other.target)).toBe(false);
    }
  });

  if (problem.kind === 'chooseTable') {
    test(`offers at least ${MIN_CHOICES} different tables on every dataset`, async () => {
      const datasets = await prepareDatasets(execute, problem);
      for (const index of datasets.keys()) {
        const choices = await prepareChoices(execute, problem, datasets, index);
        expect(choices.length).toBeGreaterThanOrEqual(MIN_CHOICES);
      }
    });
  }
});
