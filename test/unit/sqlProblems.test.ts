import { describe, expect, test } from 'vitest';

import { outcomesMatch } from '../../src/problems/sql/outcome';
import { postgresqlProblemSet } from '../../src/problems/sql/postgresql/problemSet';
import { numberedProblems, type SqlProblemSet } from '../../src/problems/sql/problemSet';
import { sqlProblemSets } from '../../src/problems/sql/problemSets';
import { type ExecuteSql, gradeAnswer, prepareChoices, prepareDatasets } from '../../src/problems/sql/run';
import { gradeStep, prepareSteps } from '../../src/problems/sql/steps/run';
import type { SqlProblem } from '../../src/problems/sql/types';
import { loadSqlInterpreter } from '../../src/sql/dialects';

// Problem authors only see a broken definition when its page fails to prepare, so every definition is run here.
const MIN_CHOICES = 3;

const execute: ExecuteSql = async (dialect, setups, query, options) => {
  const interpreter = await loadSqlInterpreter(dialect);
  const prepared = interpreter.prepare(query);
  return setups.map((setup) => prepared.run(setup, options));
};

const problemsOf = (problemSet: SqlProblemSet): SqlProblem[] =>
  numberedProblems(problemSet).map(({ problem }) => problem);
const problems = sqlProblemSets.flatMap((problemSet) => problemsOf(problemSet));

// Right SQL that writes the required syntax otherwise than the model answer.
const RIGHT_ANSWERS: Record<string, string[]> = {
  'between-price': ['select name, price from products where price between 100 and 200'],
  'left-join-no-orders': [
    'SELECT c.name FROM customers c LEFT OUTER JOIN orders o ON o.customer_id = c.id WHERE o.id IS NULL;',
  ],
  'subquery-max-price': [
    'SELECT name, price FROM products WHERE price = (SELECT COALESCE(MAX(price), 0) FROM products);',
  ],
  'subquery-from': [
    'SELECT category, total FROM ((SELECT category, SUM(stock) AS total FROM products GROUP BY category)) AS t WHERE total >= 20;',
    'SELECT category, total FROM (WITH stocks AS (SELECT category, stock FROM products) SELECT category, SUM(stock) AS total FROM stocks GROUP BY category) AS t WHERE total >= 20;',
  ],
  'view-drinks': [
    `CREATE VIEW "drinks" AS SELECT name, price FROM products WHERE category = '飲み物';
SELECT * FROM "drinks" WHERE price >= 150;`,
  ],
  'create-table-references': [
    `CREATE TABLE scores (student_id INTEGER PRIMARY KEY REFERENCES students (id), score INTEGER DEFAULT 0);
INSERT INTO scores SELECT id FROM students;`,
    `CREATE TABLE scores (student_id INTEGER PRIMARY KEY REFERENCES students (id), score INTEGER DEFAULT 0);
INSERT INTO scores SELECT id FROM students ORDER BY COALESCE(grade, 0);`,
  ],
};

// SQL that a problem statement rules out but that gives the target on the dataset that learners see, so that only the
// other datasets, the column names, the checks, or the required syntax of the problem fail it.
const WRONG_ANSWERS: Record<string, string[]> = {
  'between-price': [
    'SELECT name, price FROM products WHERE price >= 100 AND price <= 200;',
    'SELECT name, price FROM products WHERE price >= 100 AND price <= 200; -- BETWEEN',
    'SELECT name, price AS "between" FROM products WHERE price >= 100 AND price <= 200;',
  ],
  'in-cities': ["SELECT name, city FROM members WHERE city = '東京' OR city = '大阪';"],
  'left-join-no-orders': ['SELECT name FROM customers WHERE id NOT IN (SELECT customer_id FROM orders);'],
  'like-name-ends': ["SELECT name FROM members WHERE name LIKE '%藤%';"],
  'where-stock-below-10': ['SELECT * FROM products WHERE stock <= 10;'],
  'arithmetic-tax': ['SELECT name, price * 1.1 FROM products;'],
  'subquery-max-price': ['SELECT name, price FROM products ORDER BY price DESC LIMIT 1;'],
  'subquery-exists': [
    'SELECT b.title FROM books b JOIN orders o ON o.book_id = b.id WHERE o.quantity >= 2;',
    'SELECT DISTINCT b.title FROM books b JOIN orders o ON o.book_id = b.id WHERE o.quantity >= 2;',
  ],
  'case-stock-status': [
    `SELECT name,
  CASE WHEN stock = 0 THEN '売り切れ' WHEN stock <= 10 THEN '残りわずか' ELSE '在庫あり' END AS status
FROM products;`,
  ],
  'update-restock': ['UPDATE products SET stock = stock + 10 WHERE stock <= 10;'],
  'create-table-references': [
    `CREATE TABLE scores (student_id INTEGER PRIMARY KEY REFERENCES students (id), score INTEGER);
INSERT INTO scores SELECT id, 0 FROM students;`,
    `CREATE TABLE scores (student_id INTEGER PRIMARY KEY REFERENCES students (id), score INTEGER DEFAULT 0);
INSERT INTO scores SELECT id, 0 FROM students;`,
  ],
  'subquery-from': [
    'SELECT category, sum FROM (SELECT category, SUM(stock) FROM products GROUP BY category) AS t WHERE sum >= 20;',
  ],
  'view-drinks': [
    `CREATE TABLE drinks AS SELECT name, price FROM products WHERE category = '飲み物';
SELECT * FROM drinks WHERE price >= 150;`,
    "SELECT name, price FROM products WHERE category = '飲み物' AND price >= 150;",
    `CREATE VIEW drinks AS SELECT name, price FROM products WHERE category = '飲み物' AND price >= 150;
SELECT * FROM drinks WHERE price >= 150;`,
    `CREATE VIEW drinks AS SELECT name, price FROM products WHERE category = '飲み物';
SELECT name, price FROM products WHERE category = '飲み物' AND price >= 150;`,
  ],
  'view-category-stock': [
    `CREATE VIEW category_stock AS SELECT category, SUM(stock) AS stock_total FROM products GROUP BY category;
SELECT * FROM category_stock WHERE stock_total >= 20;`,
    `CREATE VIEW category_stock AS SELECT category, SUM(stock) AS total FROM products GROUP BY category HAVING SUM(stock) >= 20;
SELECT * FROM category_stock WHERE total >= 20;`,
    `CREATE VIEW category_stock AS SELECT category, SUM(stock) AS total FROM products GROUP BY category;
SELECT category, SUM(stock) AS total FROM products GROUP BY category HAVING SUM(stock) >= 20;`,
    'SELECT category, SUM(stock) AS total FROM products GROUP BY category HAVING SUM(stock) >= 20;',
  ],
  'transaction-commit': [
    'BEGIN;\nUPDATE products SET price = price - 20 WHERE stock >= 20;',
    'UPDATE products SET price = price - 20 WHERE stock >= 20;\nBEGIN;\nCOMMIT;',
    `BEGIN;
UPDATE products SET price = price - 20 WHERE stock >= 20;
ROLLBACK;
UPDATE products SET price = price - 20 WHERE stock >= 20;
COMMIT;`,
  ],
  'window-row-number': ['SELECT name, price, ROW_NUMBER() OVER (ORDER BY price) AS no FROM products;'],
  'window-rank-partition': [
    'SELECT name, category, price, ROW_NUMBER() OVER (PARTITION BY category ORDER BY price DESC) AS price_rank FROM products;',
  ],
};

// Recorded submissions and the queries that a page caches are told apart by the ID.
test('gives every problem of the problem sets its own ID', () => {
  const ids = problems.map(({ id }) => id);
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
});

describe.each(problems.map((problem) => [problem.id, problem] as const))('%s', (_, problem) => {
  test('passes from the server to client components as plain data', () => {
    // oxlint-disable-next-line unicorn/prefer-structured-clone -- structuredClone keeps a RegExp, which client components refuse.
    expect(JSON.parse(JSON.stringify(problem))).toEqual(problem);
  });

  test('runs its SQL on every dataset, each giving a different target', async () => {
    const datasets = await prepareDatasets(execute, problem);
    for (const [index, dataset] of datasets.entries()) {
      for (const other of datasets.slice(index + 1)) expect(outcomesMatch(dataset.target, other.target)).toBe(false);
    }
  });

  if (problem.kind === 'writeSql' && (problem.refusedStatements || problem.checks || problem.requiredSyntax)) {
    test('passes its own answer, which refuses every refused statement, runs every check, and has the required syntax', async () => {
      const datasets = await prepareDatasets(execute, problem);
      const { verdict } = await gradeAnswer(execute, problem, datasets, problem.answer);
      expect(verdict).toBe('correct');
    });
  }

  const rightAnswers = problem.kind === 'writeSql' ? RIGHT_ANSWERS[problem.id] : undefined;
  if (problem.kind === 'writeSql' && rightAnswers) {
    test.each(rightAnswers)('passes %s', async (query) => {
      const datasets = await prepareDatasets(execute, problem);
      const { verdict } = await gradeAnswer(execute, problem, datasets, query);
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

const postgresqlAnswers = problemsOf(postgresqlProblemSet).map(({ answer }) => answer);
const problemsForOtherDialects = sqlProblemSets
  .filter((problemSet) => problemSet !== postgresqlProblemSet)
  .flatMap((problemSet) => problemsOf(problemSet))
  .filter((problem) => problem.kind === 'writeSql');

test.each(problemsForOtherDialects.map((problem) => [problem.id, problem] as const))(
  'fails every answer of the PostgreSQL problem set for %s',
  async (_, problem) => {
    const datasets = await prepareDatasets(execute, problem);
    for (const answer of postgresqlAnswers) {
      const { verdict } = await gradeAnswer(execute, problem, datasets, answer);
      expect(verdict, answer).not.toBe('correct');
    }
  }
);

// Step mode grades the SQL up to a step, whose table can be right although the SQL lacks the required syntax.
test.each([
  ['between-price', 'SELECT * FROM products WHERE price BETWEEN 100 AND 200', undefined],
  ['between-price', 'SELECT * FROM products WHERE price >= 100 AND price <= 200', 'BETWEEN'],
  ['in-cities', "SELECT * FROM members WHERE city IN ('大阪', '東京')", undefined],
  ['in-cities', "SELECT * FROM members WHERE city = '東京' OR city = '大阪'", 'IN'],
  ['in-cities', "SELECT * FROM members WHERE city NOT IN ('名古屋', '福岡', '札幌', '仙台', '横浜')", 'IN'],
  // The first step makes the query of `EXISTS`, which the next step puts into it.
  ['subquery-exists', 'SELECT * FROM orders WHERE quantity >= 2', undefined],
])('grades the syntax of the first step of %s: %s', async (id, query, missing) => {
  const problem = problems.find((candidate) => candidate.id === id);
  if (problem?.kind !== 'writeSql') throw new Error(`${id} asks for no SQL.`);
  const plan = await prepareSteps(execute, problem, await prepareDatasets(execute, problem));
  if (typeof plan === 'string') throw new TypeError(`${id} has no steps: ${plan}`);
  const [step] = plan.steps;
  const grade = await gradeStep(execute, problem, query, step, step.query?.sources ?? plan.sources);
  expect(grade).toEqual(missing === undefined ? { verdict: 'correct' } : { verdict: 'incorrect', missing });
});
