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
  'where-born-before': ["SELECT name, born_on FROM animals WHERE born_on < TO_DATE('2015/01/01', 'YYYY/MM/DD');"],
  'offset-fetch-dishes': [
    `SELECT name, price FROM (
  SELECT name, price, ROW_NUMBER() OVER (ORDER BY price DESC) AS n FROM dishes
) WHERE n BETWEEN 3 AND 5 ORDER BY n;`,
  ],
  'left-join-total-hours': [
    `SELECT r.name, COALESCE(SUM(t.hours), 0) total_hours FROM riders r, rentals t
WHERE t.rider_id(+) = r.id GROUP BY r.id, r.name;`,
  ],
  'minus-west-only': [
    'SELECT item FROM west_shop EXCEPT SELECT item FROM east_shop;',
    'SELECT item FROM west_shop WHERE item NOT IN (SELECT item FROM east_shop);',
  ],
  'subquery-top-of-kind': [
    'SELECT kind, name, price FROM dishes d WHERE price = (SELECT MAX(price) FROM dishes WHERE kind = d.kind);',
  ],
  'create-table-identity': [
    `CREATE TABLE stations (
  id INTEGER GENERATED ALWAYS AS IDENTITY,
  name VARCHAR2(10 CHAR) NOT NULL,
  CONSTRAINT stations_pk PRIMARY KEY (id)
);
INSERT INTO stations (name) VALUES ('北口');
INSERT INTO stations (name) VALUES ('市役所前');
INSERT INTO stations (name) VALUES ('大橋');`,
  ],
  'create-table-check': [
    `CREATE TABLE fares (
  line_id NUMBER PRIMARY KEY,
  price NUMBER DEFAULT 200,
  FOREIGN KEY (line_id) REFERENCES lines (id),
  CHECK (price >= 100 AND price <= 1000)
);
INSERT INTO fares (line_id) SELECT id FROM lines;`,
    `CREATE TABLE fares (
  line_id INTEGER PRIMARY KEY REFERENCES lines (id),
  price INTEGER DEFAULT 200 CHECK (price BETWEEN 100 AND 1000)
);
INSERT INTO fares (line_id) SELECT id FROM lines;`,
  ],
  'window-top-two-of-kind': [
    `WITH ranked AS (SELECT dishes.*, RANK() OVER (PARTITION BY kind ORDER BY price DESC) AS r FROM dishes)
SELECT kind, name, price FROM ranked WHERE r <= 2;`,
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
  'movie-quoted-aliases': ["SELECT title AS 'movie title', genre AS 'movie genre' FROM movies;"],
  'not-in-departments': [
    "SELECT name, department FROM employees WHERE NOT department IN ('営業', '総務');",
    "SELECT name, department FROM employees 社員 WHERE NOT ((社員.department) IN ('営業', '総務'));",
  ],
  'limit-second-to-fifth': ['SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 4 OFFSET 1;'],
  'count-high-salary': [
    'SELECT department, COUNT(CASE WHEN salary >= 300000 THEN 1 END) AS high_count FROM employees GROUP BY department;',
  ],
  'insert-two-employees': [
    `INSERT INTO employees VALUES (11, '相沢', '営業', 250000, '2026-04-01', NULL);
INSERT INTO employees VALUES (12, '今野', '人事', 255000, '2026-04-01', NULL);`,
  ],
  'subquery-not-exists': [
    'SELECT name, prefecture FROM guests g WHERE NOT ((EXISTS (SELECT * FROM stays s WHERE s.guest_id = g.id)));',
  ],
  'subquery-most-nights': [
    'SELECT MAX(total) FROM ((SELECT guest_id, SUM(nights) AS total FROM stays GROUP BY guest_id)) AS t;',
  ],
  'window-longest-by-genre': [
    `WITH ranked AS (SELECT movies.*, RANK() OVER (PARTITION BY genre ORDER BY minutes DESC) AS r FROM movies)
SELECT genre, title, minutes FROM ranked WHERE r = 1;`,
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
    `SELECT AVG(s) FROM (
  WITH amounts AS (SELECT category, amount FROM expenses) SELECT SUM(amount) AS s FROM amounts GROUP BY category
);`,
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
  'view-favorite-songs': [
    `CREATE VIEW favorite_songs AS SELECT title, artist, seconds FROM songs WHERE rating >= 4;
SELECT f.* FROM "favorite_songs" AS f WHERE (f.seconds < 240);`,
  ],
  'transaction-tidy-expenses': [
    `BEGIN TRANSACTION;
DELETE FROM expenses WHERE amount < 500;
UPDATE expenses SET category = '生活費' WHERE category = '日用品';
COMMIT TRANSACTION;`,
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
  'where-hired-since': ["SELECT name, hired_on FROM employees WHERE hired_on > '2020-01-01';"],
  'not-in-departments': [
    "SELECT name, department FROM employees WHERE department <> '営業' AND department <> '総務';",
    "SELECT name, department FROM employees WHERE department <> '営業' AND department <> '総務'; # NOT IN (",
    "SELECT name, department FROM employees WHERE NOT department = '営業' AND department IN ('開発', '人事', '広報');",
  ],
  'between-hired-dates': [
    "SELECT name, hired_on FROM employees WHERE hired_on >= '2018-01-01' AND hired_on <= '2021-12-31';",
  ],
  'like-two-characters': ["SELECT name, department FROM employees WHERE name LIKE '%田';"],
  'round-hourly-salary': ['SELECT name, salary DIV 160 AS hourly FROM employees;'],
  'having-average-minutes': ['SELECT genre, AVG(minutes) FROM movies GROUP BY genre HAVING AVG(minutes) > 110;'],
  'subquery-same-department': [
    "SELECT e.name, e.department FROM employees e JOIN employees a ON e.department = a.department WHERE a.name = '青木';",
    "SELECT name, department FROM employees WHERE department = (SELECT '営業');",
  ],
  'subquery-not-exists': ['SELECT name, prefecture FROM guests WHERE id NOT IN (SELECT guest_id FROM stays);'],
  'case-score-level': [
    `SELECT title,
  CASE WHEN score IS NULL THEN '未評価' WHEN score > 80 THEN '高評価' ELSE '普通' END AS level
FROM movies;`,
  ],
  'with-department-average': [
    `SELECT name, department, salary FROM employees e
WHERE salary > (SELECT AVG(salary) FROM employees a WHERE a.department = e.department);`,
  ],
  'create-table-players': [
    `CREATE TABLE players (id INT PRIMARY KEY, name VARCHAR(10) NOT NULL);
INSERT INTO players VALUES (1, '佐野'), (2, '関'), (3, '土屋');`,
    `CREATE TABLE players (id INT PRIMARY KEY AUTO_INCREMENT, name VARCHAR(5) NOT NULL);
INSERT INTO players (name) VALUES ('佐野'), ('関'), ('土屋');`,
  ],
  'create-table-season-points': [
    `CREATE TABLE season_points (team_id INT PRIMARY KEY, season INT NOT NULL, point INT NOT NULL DEFAULT 0);
INSERT INTO season_points (team_id, season) SELECT id, 2026 FROM teams;`,
    `CREATE TABLE season_points (team_id INT, season INT, point INT NOT NULL, PRIMARY KEY (team_id, season));
INSERT INTO season_points SELECT id, 2026, 0 FROM teams;`,
    `CREATE TABLE season_points (team_id INT, season INT, point INT NOT NULL DEFAULT 0, PRIMARY KEY (team_id, season));
INSERT INTO season_points SELECT id, 2026, 0 FROM teams;`,
  ],
  'create-table-foreign-key': [
    `CREATE TABLE coaches (id INT PRIMARY KEY, name VARCHAR(20) NOT NULL, team_id INT REFERENCES teams (id));
INSERT INTO coaches VALUES (1, '今村', 1), (2, '原口', 2);`,
    `CREATE TABLE coaches (
  id INT PRIMARY KEY, name VARCHAR(10) NOT NULL, team_id INT, FOREIGN KEY (team_id) REFERENCES teams (id)
);
INSERT INTO coaches VALUES (1, '今村', 1), (2, '原口', 2);`,
    `CREATE TABLE coaches (
  id INT PRIMARY KEY, name VARCHAR(20) NOT NULL, team_id INT, FOREIGN KEY (team_id) REFERENCES coaches (id)
);
INSERT INTO coaches VALUES (1, '今村', 1), (2, '原口', 2);`,
  ],
  'view-stay-details': [
    `CREATE TABLE stay_details AS
SELECT g.name AS guest, r.name AS room, s.nights
FROM stays s JOIN guests g ON s.guest_id = g.id JOIN rooms r ON s.room_id = r.id;
SELECT * FROM stay_details WHERE nights >= 2;`,
    `CREATE VIEW stay_details AS
SELECT g.name AS guest, r.name AS room, s.nights
FROM stays s JOIN guests g ON s.guest_id = g.id JOIN rooms r ON s.room_id = r.id WHERE s.nights >= 2;
SELECT * FROM stay_details WHERE nights >= 2;`,
    `CREATE VIEW stay_details AS
SELECT g.name AS guest, r.name AS room, s.nights
FROM stays s JOIN guests g ON s.guest_id = g.id JOIN rooms r ON s.room_id = r.id;
SELECT g.name AS guest, r.name AS room, s.nights
FROM stays s JOIN guests g ON s.guest_id = g.id JOIN rooms r ON s.room_id = r.id WHERE s.nights >= 2;`,
  ],
  'view-department-stats': [
    `SELECT department, COUNT(*) AS members, MAX(salary) AS top_salary FROM employees
GROUP BY department HAVING COUNT(*) >= 2;`,
  ],
  'transaction-move-salary': [
    `START TRANSACTION;
UPDATE employees SET salary = salary - 5000 WHERE id = 1;
UPDATE employees SET salary = salary + 5000 WHERE id = 2;`,
    `UPDATE employees SET salary = salary - 5000 WHERE id = 1;
UPDATE employees SET salary = salary + 5000 WHERE id = 2;
START TRANSACTION;
COMMIT;`,
    `START TRANSACTION;
UPDATE employees SET salary = salary - 5000 WHERE id = 1;
COMMIT;
START TRANSACTION;
UPDATE employees SET salary = salary + 5000 WHERE id = 2;
COMMIT;`,
  ],
  'window-longest-by-genre': [
    `SELECT genre, title, minutes
FROM (SELECT movies.*, RANK() OVER (PARTITION BY genre ORDER BY minutes DESC, id) AS r FROM movies) AS ranked
WHERE r = 1;`,
    `SELECT m.genre, m.title, m.minutes FROM movies m
JOIN (SELECT genre, MAX(minutes) AS longest FROM movies GROUP BY genre) AS l
ON m.genre = l.genre AND m.minutes = l.longest;`,
  ],
  'animal-quoted-aliases': ['SELECT name AS animal_name, born_on AS born_on FROM animals;'],
  'where-born-before': ["SELECT name, born_on FROM animals WHERE born_on <= DATE '2015-01-01';"],
  'where-heavier-than-50': ['SELECT * FROM animals WHERE weight >= 50;'],
  'in-kinds-and-price': [
    "SELECT name, kind, price FROM dishes WHERE (kind = '和食' OR kind = '中華') AND price <= 800;",
    "SELECT name, kind, price FROM dishes WHERE kind IN ('和食', '中華') AND price < 800;",
  ],
  'like-contains-curry': ["SELECT name, price FROM dishes WHERE name LIKE 'カレー%' OR name LIKE '%カレー';"],
  'unknown-calories': ['SELECT name, price FROM dishes WHERE calories IS NULL AND price > 400;'],
  'order-by-nulls-last': ['SELECT name, calories, price FROM dishes ORDER BY calories DESC, price;'],
  'trunc-takeout-price': ['SELECT name, ROUND(price * 1.08) AS takeout_price FROM dishes;'],
  'having-average-price': ['SELECT kind, AVG(price) FROM dishes GROUP BY kind HAVING AVG(price) < 800;'],
  'left-join-total-hours': [
    `SELECT r.name, SUM(t.hours) AS total_hours FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id
GROUP BY r.id, r.name;`,
    `SELECT r.name, NVL(SUM(t.hours), 0) AS total_hours FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id
GROUP BY r.name;`,
    `SELECT DISTINCT r.name, NVL(SUM(t.hours), 0) AS total_hours FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id
GROUP BY r.id, r.name;`,
  ],
  'join-expensive-bikes': [
    `SELECT DISTINCT r.city, r.name, b.name
FROM rentals t JOIN riders r ON t.rider_id = r.id JOIN bikes b ON t.bike_id = b.id WHERE b.fee >= 500;`,
  ],
  'full-join-shops': [
    `SELECT e.item AS item, e.price AS east_price, w.price AS west_price
FROM east_shop e LEFT JOIN west_shop w ON e.item = w.item;`,
  ],
  'union-cheap-items': [
    `SELECT item, price FROM east_shop WHERE price <= 200
UNION ALL
SELECT item, price FROM west_shop WHERE price <= 200
ORDER BY price;`,
  ],
  'subquery-long-rented-bikes': [
    'SELECT DISTINCT b.name, b.fee FROM bikes b JOIN rentals t ON t.bike_id = b.id WHERE t.hours >= 3;',
  ],
  'subquery-rownum': [
    'SELECT name, price FROM dishes ORDER BY price DESC FETCH FIRST 3 ROWS ONLY;',
    'SELECT name, price FROM dishes WHERE ROWNUM <= 3 ORDER BY price DESC;',
  ],
  'case-weight-class': [
    `SELECT name,
  CASE WHEN weight > 1000 THEN '大型' WHEN weight >= 100 THEN '中型' ELSE '小型' END AS weight_class
FROM animals;`,
  ],
  'insert-select-items': [
    'INSERT INTO east_shop SELECT item, price FROM west_shop MINUS SELECT item, price FROM east_shop;',
  ],
  'create-table-identity': [
    `CREATE TABLE stations (id NUMBER PRIMARY KEY, name VARCHAR2(10 CHAR) NOT NULL);
INSERT INTO stations VALUES (1, '北口'), (2, '市役所前'), (3, '大橋');`,
    `CREATE TABLE stations (id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, name VARCHAR2(10 CHAR) NOT NULL);
INSERT INTO stations (name) VALUES ('北口');
INSERT INTO stations (name) VALUES ('市役所前');
INSERT INTO stations (name) VALUES ('大橋');`,
  ],
  'create-table-check': [
    `CREATE TABLE fares (line_id NUMBER PRIMARY KEY REFERENCES lines (id), price NUMBER DEFAULT 200);
INSERT INTO fares (line_id) SELECT id FROM lines;`,
    `CREATE TABLE fares (
  line_id NUMBER PRIMARY KEY REFERENCES lines (id),
  price NUMBER DEFAULT 200 CHECK (price > 100 AND price < 1000)
);
INSERT INTO fares (line_id) SELECT id FROM lines;`,
    `CREATE TABLE fares (
  line_id NUMBER PRIMARY KEY REFERENCES lines (id),
  price NUMBER DEFAULT 200 CHECK (price > 99 AND price < 1001)
);
INSERT INTO fares (line_id) SELECT id FROM lines;`,
    `CREATE TABLE fares (
  line_id NUMBER PRIMARY KEY REFERENCES lines (id),
  price NUMBER DEFAULT 200 CHECK (price BETWEEN 100 AND 1000)
);
INSERT INTO fares SELECT id, 200 FROM lines;`,
  ],
  'alter-table-add': [
    `ALTER TABLE lines ADD station_count NUMBER;
UPDATE lines SET station_count = CASE WHEN id = 1 THEN 12 ELSE 0 END;`,
  ],
  'view-unsponsored': [
    `CREATE VIEW unsponsored AS SELECT name, species, weight FROM animals WHERE sponsor IS NULL;
SELECT * FROM unsponsored WHERE weight <= 50;`,
    `CREATE VIEW unsponsored AS SELECT name, species, weight FROM animals WHERE sponsor IS NULL;
SELECT name, species, weight FROM animals WHERE sponsor IS NULL AND weight < 50;`,
    `CREATE VIEW unsponsored AS SELECT name, species, weight FROM animals;
SELECT * FROM unsponsored WHERE weight < 50 AND name IN (SELECT name FROM animals WHERE sponsor IS NULL);`,
    `CREATE VIEW unsponsored AS SELECT name, species, weight FROM animals WHERE sponsor IS NULL AND weight < 50;
SELECT * FROM unsponsored;`,
    `CREATE TABLE unsponsored AS SELECT name, species, weight FROM animals WHERE sponsor IS NULL;
SELECT * FROM unsponsored WHERE weight < 50;`,
  ],
  'view-rental-charges': [
    `SELECT t.id, b.name, b.fee * t.hours AS charge
FROM rentals t JOIN bikes b ON t.bike_id = b.id WHERE b.fee * t.hours >= 1000;`,
    `CREATE VIEW rental_charges AS
SELECT t.id, b.name, b.fee * t.hours AS charge
FROM rentals t JOIN bikes b ON t.bike_id = b.id WHERE b.fee * t.hours >= 1000;
SELECT * FROM rental_charges;`,
  ],
  'transaction-delete-rider': ['DELETE FROM rentals WHERE rider_id = 1;\nDELETE FROM riders WHERE id = 1;'],
  'window-top-two-of-kind': [
    `SELECT kind, name, price FROM dishes d
WHERE (SELECT COUNT(*) FROM dishes o WHERE o.kind = d.kind AND o.price > d.price) < 2;`,
    `WITH ranked AS (
  SELECT dishes.*,
    RANK() OVER (PARTITION BY kind ORDER BY price DESC) AS r,
    DENSE_RANK() OVER (PARTITION BY kind ORDER BY price DESC) AS d
  FROM dishes
)
SELECT kind, name, price FROM ranked WHERE d <= 2;`,
  ],
  'where-spent-since-may': ["SELECT item, spent_on FROM expenses WHERE spent_on > '2026-05-01';"],
  'between-seconds': ['SELECT title, seconds FROM songs WHERE seconds >= 180 AND seconds <= 240;'],
  'glob-capital-b': [
    "SELECT title, artist FROM songs WHERE title LIKE 'B%';",
    "SELECT title, artist FROM songs WHERE SUBSTR(title, 1, 1) = 'B';",
  ],
  'round-minutes': ['SELECT title, ROUND(seconds / 60, 1) AS minutes FROM songs;'],
  'sum-may-expenses': [
    "SELECT SUM(amount) FROM expenses WHERE spent_on > '2026-05-01' AND spent_on < '2026-05-31';",
    "SELECT SUM(amount) FROM expenses WHERE SUBSTR(spent_on, 6, 2) = '05';",
  ],
  'total-medical': ["SELECT SUM(amount) FROM expenses WHERE category = '医療費';"],
  'having-ten-minutes': ['SELECT artist, COUNT(*), SUM(seconds) FROM songs GROUP BY artist HAVING SUM(seconds) > 600;'],
  'join-long-rentals': [
    `SELECT DISTINCT r.name, t.hours FROM rentals t JOIN riders r ON t.rider_id = r.id
WHERE t.hours >= 3 ORDER BY t.hours DESC;`,
  ],
  'left-join-hours-by-rider': [
    'SELECT r.name, IFNULL(SUM(t.hours), 0) FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id GROUP BY r.name;',
    `SELECT DISTINCT r.name, IFNULL(SUM(t.hours), 0) FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id
GROUP BY r.id;`,
  ],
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
  'subquery-average-of-totals': [
    'SELECT AVG(total) FROM (SELECT DISTINCT SUM(amount) AS total FROM expenses GROUP BY category);',
  ],
  'case-song-rating': [
    `SELECT title,
  CASE WHEN rating = 5 THEN 'お気に入り' WHEN rating >= 3 THEN '好き' ELSE 'ふつう' END AS feeling
FROM songs;`,
  ],
  'with-rider-hours': [
    `SELECT r.name, r.area, SUM(t.hours) AS total FROM rentals t JOIN riders r ON t.rider_id = r.id
GROUP BY r.id HAVING SUM(t.hours) >= 7;`,
    `WITH totals AS (
  SELECT r.name, r.area, SUM(t.hours) AS total FROM rentals t JOIN riders r ON t.rider_id = r.id
  GROUP BY r.name, r.area
)
SELECT name, area, total FROM totals WHERE total >= 7;`,
  ],
  'upsert-bike': [
    'UPDATE bikes SET hourly_fee = 550 WHERE id = 5;',
    "INSERT OR REPLACE INTO bikes VALUES (5, 'こまどり', '電動', 550);",
  ],
  'create-table-pots': [
    `CREATE TABLE pots (id INTEGER PRIMARY KEY, size INTEGER NOT NULL);
INSERT INTO pots VALUES (1, 12), (2, 18);`,
    `CREATE TABLE pots (id INT PRIMARY KEY, size INTEGER NOT NULL CHECK (size > 0));
INSERT INTO pots VALUES (1, 12), (2, 18);`,
    `CREATE TABLE pots (id INTEGER PRIMARY KEY, size NOT NULL CHECK (size > 0));
INSERT INTO pots VALUES (1, 12), (2, 18);`,
  ],
  'create-table-wishes': [
    `CREATE TABLE wishes (id INT PRIMARY KEY, name TEXT NOT NULL UNIQUE, price INTEGER NOT NULL DEFAULT 0);
INSERT INTO wishes (name) VALUES ('オリーブ'), ('ラベンダー');`,
    `CREATE TABLE wishes (id INTEGER PRIMARY KEY, name INTEGER NOT NULL UNIQUE, price INTEGER NOT NULL DEFAULT 0);
INSERT INTO wishes (name) VALUES ('オリーブ'), ('ラベンダー');`,
    `CREATE TABLE wishes (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, price INTEGER NOT NULL DEFAULT 0);
INSERT INTO wishes (name) VALUES ('オリーブ');
INSERT INTO wishes (name, price) VALUES ('ラベンダー', 0);`,
    `CREATE TABLE wishes (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, price INTEGER NOT NULL DEFAULT 0);
INSERT INTO wishes (id, name) VALUES (1, 'オリーブ'), (2, 'ラベンダー');`,
  ],
  'create-table-unique-pair': [
    `CREATE TABLE waterings (plant_id INTEGER NOT NULL UNIQUE, watered_on TEXT NOT NULL);
INSERT INTO waterings SELECT id, '2026-04-01' FROM plants WHERE place = '室内';`,
    `CREATE TABLE waterings (plant_id INTEGER NOT NULL, watered_on DATE NOT NULL, UNIQUE (plant_id, watered_on));
INSERT INTO waterings SELECT id, '2026-04-01' FROM plants WHERE place = '室内';`,
  ],
  'view-favorite-songs': [
    `CREATE VIEW favorite_songs AS SELECT title, artist, seconds FROM songs WHERE rating >= 4;
SELECT * FROM favorite_songs WHERE seconds <= 240;`,
    `CREATE TABLE favorite_songs AS SELECT title, artist, seconds FROM songs WHERE rating >= 4;
SELECT * FROM favorite_songs WHERE seconds < 240;`,
    `CREATE VIEW favorite_songs AS SELECT title, artist, seconds FROM songs WHERE rating >= 4;
SELECT title, artist, seconds FROM songs WHERE rating >= 4 AND seconds < 240;`,
    `CREATE VIEW favorite_songs AS SELECT title, artist, seconds FROM songs;
SELECT * FROM favorite_songs WHERE seconds < 240 AND title IN (SELECT title FROM songs WHERE rating >= 4);`,
    `CREATE VIEW favorite_songs AS SELECT title, artist, seconds FROM songs WHERE rating >= 4 AND seconds < 240;
SELECT * FROM favorite_songs;`,
  ],
  'view-bike-usage': [
    `CREATE VIEW bike_usage AS
SELECT b.name, COUNT(*) AS times, SUM(t.hours) AS total FROM rentals t JOIN bikes b ON t.bike_id = b.id
GROUP BY b.name;
SELECT * FROM bike_usage WHERE times >= 2;`,
    `CREATE VIEW bike_usage AS
SELECT b.name, COUNT(*) AS times, SUM(t.hours) AS total FROM rentals t JOIN bikes b ON t.bike_id = b.id
GROUP BY b.id HAVING COUNT(*) >= 2;
SELECT * FROM bike_usage;`,
  ],
  'transaction-tidy-expenses': [
    `BEGIN;
UPDATE expenses SET category = '生活費' WHERE category = '日用品';
DELETE FROM expenses WHERE amount < 500;`,
    `BEGIN;
UPDATE expenses SET category = '生活費' WHERE category = '日用品';
COMMIT;
BEGIN;
DELETE FROM expenses WHERE amount < 500;
COMMIT;`,
  ],
  'window-expense-total': [
    'SELECT spent_on, item, amount, SUM(amount) OVER (ORDER BY id) AS total FROM expenses;',
    'SELECT spent_on, item, amount, SUM(amount) OVER (ORDER BY spent_on, id) AS total FROM expenses;',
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
  ['not-in-departments', "SELECT * FROM employees WHERE department NOT IN ('営業', '総務')", undefined],
  ['not-in-departments', "SELECT * FROM employees WHERE department <> '営業' AND department <> '総務'", 'NOT IN'],
  // The first step makes the query of `EXISTS`, which the next step puts into it.
  ['subquery-exists', 'SELECT * FROM orders WHERE quantity >= 2', undefined],
  // Oracle names the tables of a run in upper case, unlike the model answers.
  ['where-born-before', "SELECT * FROM ANIMALS WHERE BORN_ON < DATE '2015-01-01'", undefined],
  ['minus-west-only', 'SELECT ITEM FROM WEST_SHOP', undefined],
  ['window-expense-total', 'SELECT * FROM expenses ORDER BY spent_on', undefined],
  ['in-kinds-and-price', "SELECT * FROM DISHES WHERE KIND NOT IN ('洋食', 'デザート') AND PRICE <= 800", 'IN'],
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
test.each(['glob-capital-b', 'subquery-average-of-totals'])('offers no steps for %s', async (id) => {
  const problem = problems.find((candidate) => candidate.id === id);
  if (!problem) throw new Error(`There is no problem ${id}.`);
  expect(await prepareSteps(execute, problem, await prepareDatasets(execute, problem))).toBe('unsupported');
});

// Learners cannot return to the order of `OVER` from the next step, whose SUM adds the expenses of one day together.
test('fails an order of OVER that keeps the rows in order but splits those of one day', async () => {
  const problem = problems.find((candidate) => candidate.id === 'window-expense-total');
  if (problem?.kind !== 'writeSql') throw new Error('The problem asks for no SQL.');
  const plan = await prepareSteps(execute, problem, await prepareDatasets(execute, problem));
  if (typeof plan === 'string') throw new TypeError(`The problem has no steps: ${plan}`);
  const query = 'SELECT * FROM expenses ORDER BY spent_on, id;';
  expect(await gradeStep(execute, problem, query, plan.steps[0], plan.sources)).toEqual({
    verdict: 'incorrectOnHidden',
  });
});
