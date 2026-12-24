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
  'song-quoted-aliases': ["SELECT artist AS 'artist name', title AS 'song title' FROM songs;"],
  'total-medical': ["SELECT IFNULL(SUM(amount), 0) FROM expenses WHERE category = '医療費';"],
  'most-expensive-by-category': [
    `SELECT category, item, amount FROM expenses e
WHERE amount = (SELECT MAX(amount) FROM expenses WHERE category = e.category);`,
  ],
  'left-join-unused-bikes': [
    'SELECT b.name, b.kind FROM bikes b LEFT OUTER JOIN rentals t ON t.bike_id = b.id WHERE t.id IS NULL;',
  ],
  'subquery-average-of-totals': [
    'SELECT AVG(total) FROM (SELECT category, SUM(amount) AS total FROM expenses GROUP BY category);',
  ],
  'upsert-bike': [
    `INSERT OR IGNORE INTO bikes VALUES (5, 'こまどり', '電動', 550);
UPDATE bikes SET hourly_fee = 550 WHERE id = 5;`,
  ],
  'create-table-wishes': [
    `CREATE TABLE wishes (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, price INTEGER NOT NULL DEFAULT 0);
INSERT INTO wishes(name) VALUES ('オリーブ');
INSERT INTO wishes(name) VALUES ('ラベンダー');`,
  ],
  'create-table-unique-pair': [
    `CREATE TABLE waterings (plant_id INTEGER NOT NULL, watered_on TEXT NOT NULL, PRIMARY KEY (plant_id, watered_on));
INSERT INTO waterings SELECT id, '2026-04-01' FROM plants WHERE place = '室内';`,
  ],
  'window-latest-two': [
    `WITH numbered AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY category ORDER BY spent_on DESC) AS n FROM expenses
)
SELECT category, item, spent_on FROM numbered WHERE n < 3;`,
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
  'where-spent-since-may': ["SELECT item, spent_on FROM expenses WHERE spent_on > '2026-05-01';"],
  'between-seconds': ['SELECT title, seconds FROM songs WHERE seconds >= 180 AND seconds <= 240;'],
  'glob-capital-b': [
    "SELECT title, artist FROM songs WHERE title LIKE 'B%';",
    "SELECT title, artist FROM songs WHERE SUBSTR(title, 1, 1) = 'B';",
  ],
  'round-minutes': ['SELECT title, ROUND(seconds / 60, 1) AS minutes FROM songs;'],
  'sum-may-expenses': ["SELECT SUM(amount) FROM expenses WHERE spent_on > '2026-05-01' AND spent_on < '2026-05-31';"],
  'total-medical': ["SELECT SUM(amount) FROM expenses WHERE category = '医療費';"],
  'having-ten-minutes': ['SELECT artist, COUNT(*), SUM(seconds) FROM songs GROUP BY artist HAVING SUM(seconds) > 600;'],
  'left-join-unused-bikes': ['SELECT name, kind FROM bikes WHERE id NOT IN (SELECT bike_id FROM rentals);'],
  'except-dinner-only': [
    'SELECT name FROM (SELECT name, price FROM dinner_menu EXCEPT SELECT name, price FROM lunch_menu);',
  ],
  'union-cheapest-three': [
    `SELECT name, price FROM lunch_menu
UNION ALL
SELECT name, price FROM dinner_menu
ORDER BY price LIMIT 3;`,
  ],
  'subquery-longer-than-song': ['SELECT title, seconds FROM songs WHERE seconds > 215;'],
  'subquery-exists-long-rental': [
    'SELECT DISTINCT b.name, b.kind FROM bikes b JOIN rentals t ON t.bike_id = b.id WHERE t.hours >= 4;',
  ],
  'case-song-rating': [
    `SELECT title,
  CASE WHEN rating = 5 THEN 'お気に入り' WHEN rating >= 3 THEN '好き' ELSE 'ふつう' END AS feeling
FROM songs;`,
  ],
  'with-rider-hours': [
    `SELECT r.name, r.area, SUM(t.hours) AS total FROM rentals t JOIN riders r ON t.rider_id = r.id
GROUP BY r.id HAVING SUM(t.hours) >= 7;`,
  ],
  'upsert-bike': [
    'UPDATE bikes SET hourly_fee = 550 WHERE id = 5;',
    "INSERT OR REPLACE INTO bikes VALUES (5, 'こまどり', '電動', 550);",
  ],
  'create-table-check': [
    `CREATE TABLE pots (id INTEGER PRIMARY KEY, size INTEGER NOT NULL);
INSERT INTO pots VALUES (1, 12), (2, 18);`,
  ],
  'create-table-wishes': [
    `CREATE TABLE wishes (id INT PRIMARY KEY, name TEXT NOT NULL UNIQUE, price INTEGER NOT NULL DEFAULT 0);
INSERT INTO wishes (id, name) VALUES (1, 'オリーブ'), (2, 'ラベンダー');`,
    `CREATE TABLE wishes (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, price INTEGER NOT NULL DEFAULT 0);
INSERT INTO wishes (id, name) VALUES (1, 'オリーブ'), (2, 'ラベンダー');`,
  ],
  'create-table-unique-pair': [
    `CREATE TABLE waterings (plant_id INTEGER NOT NULL UNIQUE, watered_on TEXT NOT NULL);
INSERT INTO waterings SELECT id, '2026-04-01' FROM plants WHERE place = '室内';`,
  ],
  'view-favorite-songs': [
    `CREATE TABLE favorite_songs AS SELECT title, artist, seconds FROM songs WHERE rating >= 4;
SELECT * FROM favorite_songs WHERE seconds < 240;`,
  ],
  'transaction-tidy-expenses': [
    `BEGIN;
UPDATE expenses SET category = '生活費' WHERE category = '日用品';
DELETE FROM expenses WHERE amount < 500;`,
  ],
  'window-expense-total': ['SELECT spent_on, item, amount, SUM(amount) OVER (ORDER BY id) AS total FROM expenses;'],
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

// The parts of step mode cannot finish these answers, so learners who started their steps would be stuck.
test.each(['glob-capital-b', 'most-expensive-by-category', 'subquery-average-of-totals'])(
  'offers no steps for %s',
  async (id) => {
    const problem = problems.find((candidate) => candidate.id === id);
    if (!problem) throw new Error(`There is no problem ${id}.`);
    expect(await prepareSteps(execute, problem, await prepareDatasets(execute, problem))).toBe('unsupported');
  }
);
