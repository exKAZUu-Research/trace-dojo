import { describe, expect, test } from 'vitest';

import { outcomesMatch } from '../../src/problems/sql/outcome';
import { postgresqlProblems } from '../../src/problems/sql/postgresql/lessons';
import { type ExecuteSql, gradeAnswer, prepareChoices, prepareDatasets } from '../../src/problems/sql/run';
import { loadSqlInterpreter } from '../../src/sql/dialects';

// Problem authors only see a broken definition when its page fails to prepare, so every definition is run here.
const MIN_CHOICES = 3;

const execute: ExecuteSql = async (dialect, setups, query) => {
  const interpreter = await loadSqlInterpreter(dialect);
  const prepared = interpreter.prepare(query);
  return setups.map((setup) => prepared.run(setup));
};

const problems = postgresqlProblems.map(({ problem }) => problem);

// SQL that a problem statement rules out but that gives the target on the dataset that learners see, so that only the
// other datasets, the column names, or the checks of the problem fail it.
const WRONG_ANSWERS: Record<string, string[]> = {
  'like-name-ends': ["SELECT name FROM members WHERE name LIKE '%藤%';"],
  'where-stock-below-10': ['SELECT * FROM products WHERE stock <= 10;'],
  'arithmetic-tax': ['SELECT name, price * 1.1 FROM products;'],
  'subquery-max-price': ['SELECT name, price FROM products ORDER BY price DESC LIMIT 1;'],
  'subquery-exists': ['SELECT b.title FROM books b JOIN orders o ON o.book_id = b.id WHERE o.quantity >= 2;'],
  'case-stock-status': [
    `SELECT name,
  CASE WHEN stock = 0 THEN '売り切れ' WHEN stock <= 10 THEN '残りわずか' ELSE '在庫あり' END AS status
FROM products;`,
  ],
  'update-restock': ['UPDATE products SET stock = stock + 10 WHERE stock <= 10;'],
  'create-table-references': [
    `CREATE TABLE scores (student_id INTEGER PRIMARY KEY REFERENCES students (id), score INTEGER);
INSERT INTO scores SELECT id, 0 FROM students;`,
  ],
  'view-drinks': [
    `CREATE TABLE drinks AS SELECT name, price FROM products WHERE category = '飲み物';
SELECT * FROM drinks WHERE price >= 150;`,
    "SELECT name, price FROM products WHERE category = '飲み物' AND price >= 150;",
  ],
  'view-category-stock': [
    'SELECT category, SUM(stock) AS total FROM products GROUP BY category HAVING SUM(stock) >= 20;',
  ],
  'transaction-commit': ['BEGIN;\nUPDATE products SET price = price - 20 WHERE stock >= 20;'],
  'window-row-number': ['SELECT name, price, ROW_NUMBER() OVER (ORDER BY price) AS no FROM products;'],
  'window-rank-partition': [
    'SELECT name, category, price, ROW_NUMBER() OVER (PARTITION BY category ORDER BY price DESC) AS price_rank FROM products;',
  ],
};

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

  if (problem.kind === 'writeSql' && (problem.refusedStatements || problem.checks)) {
    test('passes its own answer, which refuses every refused statement and runs every check', async () => {
      const datasets = await prepareDatasets(execute, problem);
      const { verdict } = await gradeAnswer(execute, problem, datasets, problem.answer);
      expect(verdict).toBe('correct');
    });
  }

  const wrongAnswers = problem.kind === 'writeSql' ? WRONG_ANSWERS[problem.id] : undefined;
  if (problem.kind === 'writeSql' && wrongAnswers) {
    test.each(wrongAnswers)('fails %s', async (query) => {
      const datasets = await prepareDatasets(execute, problem);
      const { verdict } = await gradeAnswer(execute, problem, datasets, query);
      expect(verdict).not.toBe('correct');
    });
  }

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
