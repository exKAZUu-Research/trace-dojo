import type { SqlLesson } from '../lesson';
import { PRODUCTS } from './tables';

export const lesson16: SqlLesson = {
  title: 'ウィンドウ関数',
  topics: 'ROW_NUMBER・RANK・SUM・OVER・PARTITION BY',
  problems: [
    {
      id: 'window-rank',
      kind: 'chooseTable',
      title: '価格の順位',
      dialect: 'postgresql',
      statement:
        '商品の表 products に、次の SQL を実行します。ウィンドウ関数は、行をまとめずに、ほかの行も見た値を各行に付けます。',
      ...PRODUCTS,
      answer: 'SELECT name, price, RANK() OVER (ORDER BY price DESC) AS price_rank FROM products;',
      mistakes: [
        'SELECT name, price, RANK() OVER (ORDER BY price) AS price_rank FROM products;',
        'SELECT name, price, RANK() OVER (PARTITION BY category ORDER BY price DESC) AS price_rank FROM products;',
        'SELECT name, price, SUM(price) OVER (ORDER BY price DESC) AS price_rank FROM products;',
      ],
    },
    {
      id: 'window-partition',
      kind: 'chooseTable',
      title: 'ROW_NUMBER と PARTITION BY',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT name, category, ROW_NUMBER() OVER (PARTITION BY category ORDER BY stock) AS no FROM products;',
      mistakes: [
        'SELECT name, category, ROW_NUMBER() OVER (ORDER BY stock) AS no FROM products;',
        'SELECT name, category, ROW_NUMBER() OVER (PARTITION BY category ORDER BY stock DESC) AS no FROM products;',
        'SELECT name, category, COUNT(*) OVER (PARTITION BY category) AS no FROM products;',
      ],
    },
    {
      id: 'window-row-number',
      kind: 'writeSql',
      title: '安い順の番号',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、商品の名前 name、価格 price と、価格の安い順（価格が同じなら id の小さい順）に 1 から振った番号を、この列の順に取り出してください。番号は ROW_NUMBER() で振れます。番号の列の名前は no にします。',
      ...PRODUCTS,
      // りんご and お茶 cost the same, which RANK() OVER (ORDER BY price) numbers alike; the answer orders them by id, as
      // PostgreSQL leaves the order of rows that tie unspecified. サイダー ties with ジュース and is inserted before it, so
      // that SQL ordering by price alone, which keeps the order of insertion here, numbers them against their ids.
      datasets: [
        `INSERT INTO products VALUES
  (1, 'りんご', '果物', 150, 12),
  (2, 'バナナ', '果物', 100, 4),
  (3, 'みかん', '果物', 80, 30),
  (4, 'お茶', '飲み物', 150, 20),
  (5, 'コーヒー', '飲み物', 300, 0),
  (6, 'クッキー', '菓子', 250, 9),
  (7, 'ぶどう', '果物', 400, 7);`,
        `INSERT INTO products VALUES
  (7, 'サイダー', '飲み物', 150, 9),
  (1, '牛乳', '飲み物', 200, 15),
  (2, 'もも', '果物', 350, 6),
  (3, 'ジュース', '飲み物', 150, 25),
  (4, 'チョコ', '菓子', 100, 40),
  (5, 'せんべい', '菓子', 180, 0),
  (6, '水', '飲み物', 90, 18);`,
        PRODUCTS.datasets[2],
      ],
      answer: 'SELECT name, price, ROW_NUMBER() OVER (ORDER BY price, id) AS no FROM products;',
      columnNames: true,
    },
    {
      id: 'window-rank-partition',
      kind: 'writeSql',
      title: '分類の中での順位',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、商品の名前 name、分類 category、価格 price と、同じ分類の中で価格の高い順に付けた順位を、この列の順に取り出してください。順位は RANK() で付けられます。順位の列の名前は price_rank にします。',
      ...PRODUCTS,
      // ミルク and 牛乳 share a category and a price, which ROW_NUMBER() would number apart.
      datasets: [
        PRODUCTS.datasets[0],
        `${PRODUCTS.datasets[1]}
INSERT INTO products VALUES (8, 'ミルク', '飲み物', 200, 9);`,
        PRODUCTS.datasets[2],
      ],
      answer:
        'SELECT name, category, price, RANK() OVER (PARTITION BY category ORDER BY price DESC) AS price_rank FROM products;',
      columnNames: true,
    },
    {
      id: 'window-sum-partition',
      kind: 'writeSql',
      title: '分類の在庫の合計を並べる',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、商品の名前 name、分類 category、在庫 stock と、同じ分類の在庫の合計を、この順に取り出してください。在庫の合計の列の名前は category_total にします。GROUP BY と違い、行はまとめません。',
      ...PRODUCTS,
      answer: 'SELECT name, category, stock, SUM(stock) OVER (PARTITION BY category) AS category_total FROM products;',
      columnNames: true,
    },
  ],
};
