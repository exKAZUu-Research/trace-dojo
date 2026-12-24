// code-gauge-allow-file duplicateLines -- Each problem set owns its tables, whose values differ.
import type { SqlTables } from '../lesson';

// Each dataset has a product priced 150 and one out of stock, and no two products share a price or a stock, so that
// conditions on those values and orders by them give a different, unambiguous result on every dataset. The second has
// a stock of exactly 10, which tells `stock < 10` from `stock <= 10`.
export const PRODUCTS: SqlTables = {
  schema: `CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  category VARCHAR(10) NOT NULL,
  price INTEGER NOT NULL,
  stock INTEGER NOT NULL
);`,
  datasets: [
    `INSERT INTO products VALUES
  (1, 'りんご', '果物', 150, 12),
  (2, 'バナナ', '果物', 100, 4),
  (3, 'みかん', '果物', 80, 30),
  (4, 'お茶', '飲み物', 120, 20),
  (5, 'コーヒー', '飲み物', 300, 0),
  (6, 'クッキー', '菓子', 250, 9),
  (7, 'ぶどう', '果物', 400, 7);`,
    `INSERT INTO products VALUES
  (1, '牛乳', '飲み物', 200, 15),
  (2, 'もも', '果物', 350, 6),
  (3, 'ジュース', '飲み物', 150, 25),
  (4, 'チョコ', '菓子', 100, 40),
  (5, 'せんべい', '菓子', 180, 0),
  (6, '水', '飲み物', 90, 18),
  (7, 'あめ', '菓子', 130, 10);`,
    `INSERT INTO products VALUES
  (1, 'メロン', '果物', 800, 2),
  (2, 'ドーナツ', '菓子', 150, 22),
  (3, '紅茶', '飲み物', 160, 0),
  (4, 'いちご', '果物', 500, 11),
  (5, 'プリン', '菓子', 220, 5),
  (6, 'ゼリー', '菓子', 170, 14),
  (7, 'レモン', '果物', 110, 8),
  (8, 'ココア', '飲み物', 190, 3);`,
  ],
};

export const MEMBERS: SqlTables = {
  schema: `CREATE TABLE members (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  age INTEGER NOT NULL,
  city VARCHAR(10) NOT NULL,
  email VARCHAR(40)
);`,
  datasets: [
    `INSERT INTO members VALUES
  (1, '佐藤', 25, '東京', 'sato@example.com'),
  (2, '鈴木', 34, '大阪', NULL),
  (3, '高橋', 19, '東京', 'takahashi@example.com'),
  (4, '田中', 42, '名古屋', NULL),
  (5, '伊藤', 28, '大阪', 'ito@example.com'),
  (6, '渡辺', 50, '福岡', 'watanabe@example.com');`,
    `INSERT INTO members VALUES
  (1, '山本', 22, '札幌', NULL),
  (2, '中村', 37, '東京', 'nakamura@example.com'),
  (3, '小林', 45, '大阪', 'kobayashi@example.com'),
  (4, '加藤', 30, '東京', NULL),
  (5, '吉田', 18, '仙台', 'yoshida@example.com'),
  (6, '藤田', 26, '横浜', NULL);`,
    `INSERT INTO members VALUES
  (1, '山田', 29, '福岡', 'yamada@example.com'),
  (2, '佐々木', 63, '東京', NULL),
  (3, '山口', 24, '名古屋', 'yamaguchi@example.com'),
  (4, '松本', 35, '大阪', 'matsumoto@example.com'),
  (5, '井上', 40, '東京', 'inoue@example.com'),
  (6, '斎藤', 21, '札幌', NULL),
  (7, '林', 33, '名古屋', 'hayashi@example.com');`,
  ],
};

export const BOOKSTORE: SqlTables = {
  schema: `CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  city VARCHAR(10) NOT NULL
);
CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title VARCHAR(20) NOT NULL,
  price INTEGER NOT NULL
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  book_id INTEGER NOT NULL REFERENCES books (id),
  quantity INTEGER NOT NULL
);`,
  datasets: [
    `INSERT INTO customers VALUES (1, '佐藤', '東京'), (2, '鈴木', '大阪'), (3, '高橋', '東京'), (4, '田中', '名古屋');
INSERT INTO books VALUES (1, 'SQL入門', 2000), (2, 'Python入門', 2500), (3, '統計の基礎', 3000), (4, '料理の本', 1500);
INSERT INTO orders VALUES (1, 1, 1, 1), (2, 1, 3, 2), (3, 2, 1, 1), (4, 3, 2, 3), (5, 1, 2, 1), (6, 2, 4, 2);`,
    `INSERT INTO customers VALUES (1, '山本', '札幌'), (2, '中村', '東京'), (3, '小林', '大阪'), (4, '加藤', '東京'), (5, '吉田', '福岡');
INSERT INTO books VALUES (1, 'データベース', 2800), (2, 'Web制作', 2200), (3, '英会話', 1800);
INSERT INTO orders VALUES (1, 2, 1, 1), (2, 2, 2, 1), (3, 3, 1, 2), (4, 5, 3, 1), (5, 2, 3, 2), (6, 4, 1, 3);`,
    `INSERT INTO customers VALUES (1, '山田', '福岡'), (2, '松本', '名古屋'), (3, '井上', '東京');
INSERT INTO books VALUES (1, '数学パズル', 1200), (2, '歴史の旅', 1600), (3, '宇宙の話', 2400), (4, '絵本', 900), (5, '写真集', 3500);
INSERT INTO orders VALUES (1, 1, 5, 1), (2, 3, 1, 4), (3, 3, 4, 1), (4, 1, 2, 2), (5, 3, 3, 1), (6, 1, 1, 1), (7, 3, 5, 1);`,
  ],
};

export const STUDENTS: SqlTables = {
  schema: `CREATE TABLE students (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  grade INTEGER NOT NULL
);`,
  datasets: [
    `INSERT INTO students VALUES (1, '佐藤', 1), (2, '鈴木', 2), (3, '高橋', 1);`,
    `INSERT INTO students VALUES (1, '山本', 3), (2, '中村', 1), (3, '小林', 2);`,
    `INSERT INTO students VALUES (1, '山田', 2), (2, '松本', 1), (3, '井上', 3), (4, '林', 2);`,
  ],
};

export const COURSES: SqlTables = {
  schema: `CREATE TABLE spring_course (
  student VARCHAR(20) PRIMARY KEY
);
CREATE TABLE summer_course (
  student VARCHAR(20) PRIMARY KEY
);`,
  datasets: [
    `INSERT INTO spring_course VALUES ('佐藤'), ('鈴木'), ('高橋'), ('田中');
INSERT INTO summer_course VALUES ('高橋'), ('田中'), ('伊藤');`,
    `INSERT INTO spring_course VALUES ('山本'), ('中村');
INSERT INTO summer_course VALUES ('中村'), ('小林'), ('加藤'), ('吉田');`,
    `INSERT INTO spring_course VALUES ('山田'), ('佐々木'), ('山口'), ('松本'), ('井上');
INSERT INTO summer_course VALUES ('山口'), ('井上'), ('林'), ('山田');`,
  ],
};
