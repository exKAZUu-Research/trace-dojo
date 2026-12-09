import type { SqlProblem } from './types';

export const sqlProblems: SqlProblem[] = [
  {
    id: 'low-stock',
    kind: 'writeSql',
    title: '在庫が少ない商品',
    dialect: 'postgresql',
    statement:
      '商品の表 products から、在庫 stock が 10 個より少ない商品の名前 name と在庫 stock を、在庫の少ない順に取り出してください。',
    schema: `CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  price INTEGER NOT NULL,
  stock INTEGER NOT NULL
);`,
    datasets: [
      `INSERT INTO products VALUES
  (1, 'りんご', 150, 12),
  (2, 'バナナ', 100, 4),
  (3, 'みかん', 80, 10),
  (4, 'ぶどう', 400, 7),
  (5, 'もも', 300, 25);`,
      `INSERT INTO products VALUES
  (1, '鉛筆', 60, 3),
  (2, '消しゴム', 80, 15),
  (3, 'ノート', 150, 9),
  (4, '定規', 120, 10),
  (5, 'のり', 110, 1),
  (6, 'はさみ', 350, 20);`,
      `INSERT INTO products VALUES
  (1, 'お茶', 120, 30),
  (2, '水', 100, 8),
  (3, 'コーヒー', 300, 10),
  (4, '紅茶', 250, 2);`,
    ],
    answer: 'SELECT name, stock FROM products WHERE stock < 10 ORDER BY stock;',
  },
  {
    id: 'price-at-least',
    kind: 'chooseTable',
    title: '300 円以上の商品',
    dialect: 'postgresql',
    statement: '商品の表 products に次の SQL を実行します。返ってくる表を選んでください。',
    schema: `CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  price INTEGER NOT NULL
);`,
    datasets: [
      `INSERT INTO products VALUES
  (1, 'ノート', 150),
  (2, 'ペン', 300),
  (3, 'かばん', 2500),
  (4, '消しゴム', 80);`,
      `INSERT INTO products VALUES
  (1, 'マグカップ', 800),
  (2, 'スプーン', 300),
  (3, '皿', 300),
  (4, '箸', 250),
  (5, 'コップ', 180);`,
      `INSERT INTO products VALUES
  (1, 'うどん', 450),
  (2, 'そば', 300),
  (3, 'おにぎり', 150);`,
    ],
    answer: 'SELECT name, price FROM products WHERE price >= 300;',
    mistakes: [
      'SELECT name, price FROM products WHERE price > 300;',
      'SELECT name, price FROM products WHERE price <= 300;',
      'SELECT name, price FROM products WHERE price < 300;',
    ],
  },
  {
    id: 'add-member',
    kind: 'writeSql',
    title: '部員の追加',
    dialect: 'postgresql',
    statement: '部員の表 members に、id が 10、名前 name が「佐藤」、学年 grade が 1 の部員を追加してください。',
    schema: `CREATE TABLE members (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  grade INTEGER NOT NULL
);`,
    datasets: [
      `INSERT INTO members VALUES
  (1, '田中', 3),
  (2, '山本', 2),
  (3, '中村', 2);`,
      `INSERT INTO members VALUES
  (4, '小川', 1),
  (7, '石井', 3);`,
    ],
    answer: "INSERT INTO members (id, name, grade) VALUES (10, '佐藤', 1);",
  },
  {
    id: 'raise-drink-prices',
    kind: 'chooseTable',
    title: '飲み物の値上げ',
    dialect: 'postgresql',
    statement: '商品の表 products に次の SQL を実行します。実行した後の表 products を選んでください。',
    schema: `CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  category VARCHAR(10) NOT NULL,
  price INTEGER NOT NULL
);`,
    datasets: [
      `INSERT INTO products VALUES
  (1, 'お茶', '飲み物', 120),
  (2, 'おにぎり', '食べ物', 150),
  (3, 'コーヒー', '飲み物', 200),
  (4, 'パン', '食べ物', 180);`,
      `INSERT INTO products VALUES
  (1, '水', '飲み物', 100),
  (2, 'サンドイッチ', '食べ物', 320),
  (3, 'ジュース', '飲み物', 150);`,
      `INSERT INTO products VALUES
  (1, 'ケーキ', '食べ物', 400),
  (2, '紅茶', '飲み物', 250),
  (3, 'クッキー', '食べ物', 200),
  (4, '牛乳', '飲み物', 130),
  (5, 'ココア', '飲み物', 220);`,
    ],
    answer: "UPDATE products SET price = price + 50 WHERE category = '飲み物';",
    mistakes: [
      'UPDATE products SET price = price + 50;',
      "UPDATE products SET price = 50 WHERE category = '飲み物';",
      "UPDATE products SET price = price + 50 WHERE category <> '飲み物';",
    ],
  },
  {
    id: 'delete-cancelled-orders',
    kind: 'writeSql',
    title: '取り消された注文の削除',
    dialect: 'postgresql',
    statement: '注文の表 orders から、状態 status が「取消」の注文をすべて削除してください。',
    schema: `CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  item VARCHAR(20) NOT NULL,
  quantity INTEGER NOT NULL,
  status VARCHAR(10) NOT NULL
);`,
    datasets: [
      `INSERT INTO orders VALUES
  (1, 'ノート', 3, '発送済'),
  (2, 'ペン', 10, '取消'),
  (3, '消しゴム', 2, '受付'),
  (4, '定規', 1, '取消');`,
      `INSERT INTO orders VALUES
  (1, 'ボール', 2, '取消'),
  (2, 'ラケット', 1, '受付'),
  (3, 'シューズ', 1, '発送済'),
  (4, 'タオル', 5, '受付'),
  (5, 'ネット', 1, '取消');`,
      `INSERT INTO orders VALUES
  (1, 'カメラ', 1, '受付'),
  (2, '電池', 4, '取消'),
  (3, 'ケース', 1, '発送済');`,
    ],
    answer: "DELETE FROM orders WHERE status = '取消';",
  },
  {
    id: 'sales-by-store',
    kind: 'writeSql',
    title: '店舗ごとの売上',
    dialect: 'postgresql',
    statement:
      '売上の表 sales から、店舗 store ごとに売上 amount の合計を求めて、店舗と合計を、合計の多い順に取り出してください。合計の列には total という名前を付けてください。',
    schema: `CREATE TABLE sales (
  id INTEGER PRIMARY KEY,
  store VARCHAR(10) NOT NULL,
  amount INTEGER NOT NULL
);`,
    datasets: [
      `INSERT INTO sales VALUES
  (1, '新宿', 1200),
  (2, '渋谷', 800),
  (3, '新宿', 500),
  (4, '池袋', 1500),
  (5, '渋谷', 300);`,
      `INSERT INTO sales VALUES
  (1, '池袋', 400),
  (2, '新宿', 900),
  (3, '池袋', 700),
  (4, '渋谷', 2000),
  (5, '新宿', 100),
  (6, '池袋', 300);`,
      `INSERT INTO sales VALUES
  (1, '渋谷', 600),
  (2, '渋谷', 700),
  (3, '新宿', 1000),
  (4, '池袋', 200);`,
    ],
    answer: 'SELECT store, SUM(amount) AS total FROM sales GROUP BY store ORDER BY total DESC;',
  },
  {
    id: 'orders-per-customer',
    kind: 'chooseTable',
    title: '顧客ごとの注文の数',
    dialect: 'postgresql',
    statement: '顧客の表 customers と注文の表 orders に次の SQL を実行します。返ってくる表を選んでください。',
    schema: `CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  item VARCHAR(20) NOT NULL
);`,
    datasets: [
      `INSERT INTO customers VALUES (1, '青木'), (2, '井上'), (3, '上田');
INSERT INTO orders VALUES (1, 1, '本'), (2, 1, 'ペン'), (3, 3, 'ノート');`,
      `INSERT INTO customers VALUES (1, '加藤'), (2, '木村'), (3, '工藤'), (4, '小林');
INSERT INTO orders VALUES (1, 2, '傘'), (2, 2, '靴'), (3, 2, '帽子'), (4, 4, '鞄');`,
      `INSERT INTO customers VALUES (1, '佐々木'), (2, '鈴木');
INSERT INTO orders VALUES (1, 1, '時計'), (2, 1, '財布'), (3, 1, '眼鏡');`,
    ],
    answer: `SELECT c.name, COUNT(o.id) AS order_count
FROM customers AS c
LEFT JOIN orders AS o ON o.customer_id = c.id
GROUP BY c.id, c.name
ORDER BY c.id;`,
    mistakes: [
      `SELECT c.name, COUNT(o.id) AS order_count
FROM customers AS c
INNER JOIN orders AS o ON o.customer_id = c.id
GROUP BY c.id, c.name
ORDER BY c.id;`,
      `SELECT c.name, COUNT(*) AS order_count
FROM customers AS c
LEFT JOIN orders AS o ON o.customer_id = c.id
GROUP BY c.id, c.name
ORDER BY c.id;`,
      `SELECT c.name, COUNT(o.id) AS order_count
FROM customers AS c
LEFT JOIN orders AS o ON o.id = c.id
GROUP BY c.id, c.name
ORDER BY c.id;`,
    ],
  },
];

export const sqlProblemIdToProblem: ReadonlyMap<string, SqlProblem> = new Map(
  sqlProblems.map((problem) => [problem.id, problem])
);
