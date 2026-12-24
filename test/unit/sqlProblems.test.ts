import { describe, expect, test } from 'vitest';

import { outcomesMatch } from '../../src/problems/sql/outcome';
import { postgresqlProblems } from '../../src/problems/sql/postgresql/lessons';
import { type ExecuteSql, gradeAnswer, prepareChoices, prepareDatasets } from '../../src/problems/sql/run';
import { assembleSql, type Assembly, emptyAssembly } from '../../src/problems/sql/steps/assembly';
import { gradeStep, prepareSteps } from '../../src/problems/sql/steps/run';
import { loadSqlInterpreter } from '../../src/sql/dialects';

// Problem authors only see a broken definition when its page fails to prepare, so every definition is run here.
const MIN_CHOICES = 3;

const execute: ExecuteSql = async (dialect, setups, query, options) => {
  const interpreter = await loadSqlInterpreter(dialect);
  const prepared = interpreter.prepare(query);
  return setups.map((setup) => prepared.run(setup, options));
};

const problems = postgresqlProblems.map(({ problem }) => problem);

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
INSERT INTO scores SELECT id FROM students WHERE id > 0;`,
  ],
};

// SQL that a problem statement rules out but that gives the target on the dataset that learners see, so that only the
// other datasets, the column names, the checks, or the required syntax of the problem fail it.
const WRONG_ANSWERS: Record<string, string[]> = {
  'between-price': [
    'SELECT name, price FROM products WHERE price >= 100 AND price <= 200;',
    'SELECT name, price FROM products WHERE price >= 100 AND price <= 200; -- BETWEEN',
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

test.each([
  ['between-price', 'SELECT * FROM products WHERE price BETWEEN 100 AND 200', 'correct'],
  ['between-price', 'SELECT * FROM products WHERE price >= 100 AND price <= 200', 'incorrect'],
  ['in-cities', "SELECT * FROM members WHERE city IN ('大阪', '東京')", 'correct'],
  ['in-cities', "SELECT * FROM members WHERE city = '東京' OR city = '大阪'", 'incorrect'],
  // The EXISTS that the statement asks for belongs to a later step.
  ['subquery-exists', 'SELECT * FROM orders WHERE quantity >= 2', 'correct'],
])('grades the first step of %s with %s as %s', async (id, query, expected) => {
  const problem = problems.find((problem) => problem.id === id);
  if (problem?.kind !== 'writeSql') throw new Error(`${id} is not a writing problem`);
  const plan = await prepareSteps(execute, problem, await prepareDatasets(execute, problem));
  if (typeof plan === 'string') throw new TypeError(plan);
  const [step] = plan.steps;
  const { verdict } = await gradeStep(execute, problem, query, step, step.query?.sources ?? plan.sources);
  expect(verdict).toBe(expected);
});

test('writes the column names that the statement asks for in step mode', async () => {
  const problem = problems.find(({ id }) => id === 'window-row-number');
  if (problem?.kind !== 'writeSql') throw new Error('window-row-number is not a writing problem');
  const datasets = await prepareDatasets(execute, problem);
  const plan = await prepareSteps(execute, problem, datasets);
  if (typeof plan === 'string') throw new TypeError(plan);
  const assembly: Assembly = {
    ...emptyAssembly('products'),
    names: plan.names,
    select: [
      { kind: 'column', column: 'products.name' },
      { kind: 'column', column: 'products.price' },
      { kind: 'window', function: 'ROW_NUMBER', column: undefined },
    ],
    windowOrder: [
      { item: { kind: 'column', column: 'products.price' }, descending: false },
      { item: { kind: 'column', column: 'products.id' }, descending: false },
    ],
  };
  const clauses = plan.steps.map(({ clause }) => clause);
  const lines = assembleSql(assembly, clauses, datasets[0].initialTables);
  const { verdict } = await gradeAnswer(execute, problem, datasets, lines.map(({ sql }) => sql).join('\n'));
  expect(verdict).toBe('correct');
});

test('gives every problem set problem its own URL', () => {
  const ids = postgresqlProblems.map(({ problem }) => problem.id);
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
