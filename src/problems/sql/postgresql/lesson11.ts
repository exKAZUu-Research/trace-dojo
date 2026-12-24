import type { SqlLesson } from '../lesson';
import { BOOKSTORE, PRODUCTS } from './tables';

export const lesson11: SqlLesson = {
  title: '副問い合わせ',
  topics: 'WHERE や FROM の中の SELECT・IN・EXISTS',
  problems: [
    {
      id: 'subquery-above-average',
      kind: 'chooseTable',
      title: '平均と比べる',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT name, price FROM products WHERE price > (SELECT AVG(price) FROM products);',
      mistakes: [
        'SELECT name, price FROM products WHERE price < (SELECT AVG(price) FROM products);',
        'SELECT name, price FROM products WHERE price > (SELECT MIN(price) FROM products);',
        'SELECT name, price FROM products WHERE price >= (SELECT MAX(price) FROM products);',
      ],
    },
    {
      id: 'subquery-in-orders',
      kind: 'chooseTable',
      title: 'IN と副問い合わせ',
      dialect: 'postgresql',
      statement: '書店の顧客の表 customers、本の表 books、注文の表 orders に、次の SQL を実行します。',
      ...BOOKSTORE,
      answer: 'SELECT name FROM customers WHERE id IN (SELECT customer_id FROM orders);',
      mistakes: [
        'SELECT name FROM customers WHERE id NOT IN (SELECT customer_id FROM orders);',
        'SELECT name FROM customers WHERE id IN (SELECT book_id FROM orders);',
        'SELECT name FROM customers;',
      ],
    },
    {
      id: 'subquery-max-price',
      kind: 'writeSql',
      title: '一番高い商品',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、価格 price が最も高い商品の名前 name と価格 price を、価格の最大値を求める副問い合わせを使って取り出してください。',
      ...PRODUCTS,
      // マンゴー ties with メロン at the highest price, which SQL taking only the first row in price order misses.
      datasets: [
        ...PRODUCTS.datasets.slice(0, 2),
        `${PRODUCTS.datasets[2]}
INSERT INTO products VALUES (9, 'マンゴー', '果物', 800, 4);`,
      ],
      answer: 'SELECT name, price FROM products WHERE price = (SELECT MAX(price) FROM products);',
      requiredSyntax: [
        { pattern: String.raw`\(\s*SELECT\b[^;]*\bMAX\s*\(`, label: '価格の最大値を求める副問い合わせ' },
      ],
    },
    {
      id: 'subquery-exists',
      kind: 'writeSql',
      title: 'まとめて注文された本',
      dialect: 'postgresql',
      statement:
        '本の表 books から、数量 quantity が 2 以上の注文が注文の表 orders に 1 つでもある本の題名 title を、EXISTS を使って取り出してください。',
      ...BOOKSTORE,
      answer:
        'SELECT title FROM books b WHERE EXISTS (SELECT * FROM orders o WHERE o.book_id = b.id AND o.quantity >= 2);',
      requiredSyntax: [{ pattern: String.raw`\bEXISTS\s*\(`, label: 'EXISTS' }],
    },
    {
      id: 'subquery-from',
      kind: 'writeSql',
      title: '集計した表から選ぶ',
      dialect: 'postgresql',
      statement:
        '商品の表 products の分類 category ごとの在庫 stock の合計を、列名 total にして求める副問い合わせを FROM に書き、その中から合計が 20 以上の分類 category と合計 total を取り出してください。',
      ...PRODUCTS,
      answer:
        'SELECT category, total FROM (SELECT category, SUM(stock) AS total FROM products GROUP BY category) AS t WHERE total >= 20;',
      columnNames: true,
      requiredSyntax: [{ pattern: String.raw`\bFROM\s*\([\s(]*(?:SELECT|WITH)\b`, label: 'FROM に書いた副問い合わせ' }],
    },
  ],
};
