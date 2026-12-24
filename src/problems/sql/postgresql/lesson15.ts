import type { SqlLesson } from '../lesson';
import { PRODUCTS } from './tables';

export const lesson15: SqlLesson = {
  title: 'ビューとトランザクション',
  topics: 'CREATE VIEW・BEGIN・COMMIT・ROLLBACK',
  problems: [
    {
      id: 'transaction-rollback',
      kind: 'chooseTable',
      title: 'トランザクションの後の表',
      dialect: 'postgresql',
      statement:
        '商品の表 products に、次の SQL を実行します。BEGIN から始めた変更は、COMMIT で確定し、ROLLBACK で取り消されます。',
      ...PRODUCTS,
      answer: `BEGIN;
UPDATE products SET stock = 0 WHERE category = '果物';
ROLLBACK;
SELECT name, stock FROM products WHERE category = '果物';`,
      mistakes: [
        `BEGIN;
UPDATE products SET stock = 0 WHERE category = '果物';
COMMIT;
SELECT name, stock FROM products WHERE category = '果物';`,
        `BEGIN;
UPDATE products SET stock = stock + 1 WHERE category = '果物';
COMMIT;
SELECT name, stock FROM products WHERE category = '果物';`,
      ],
    },
    {
      id: 'view-cheap',
      kind: 'chooseTable',
      title: 'ビューから取り出す',
      dialect: 'postgresql',
      statement:
        '商品の表 products に、次の SQL を実行します。ビューは、SELECT に名前を付けて、表のように使えるようにしたものです。',
      ...PRODUCTS,
      answer: `CREATE VIEW cheap_products AS SELECT name, price FROM products WHERE price < 150;
SELECT * FROM cheap_products ORDER BY price;`,
      mistakes: [
        `CREATE VIEW cheap_products AS SELECT name, price FROM products WHERE price <= 150;
SELECT * FROM cheap_products ORDER BY price;`,
        `CREATE VIEW cheap_products AS SELECT name, price FROM products WHERE price < 150;
SELECT * FROM cheap_products ORDER BY price DESC;`,
        `CREATE VIEW cheap_products AS SELECT name, price FROM products WHERE price > 150;
SELECT * FROM cheap_products ORDER BY price;`,
      ],
    },
    {
      id: 'view-drinks',
      kind: 'writeSql',
      title: '飲み物のビュー',
      dialect: 'postgresql',
      statement:
        "商品の表 products から分類 category が '飲み物' の商品の名前 name と価格 price を取り出すビュー drinks を作り、そのビューから価格が 150 円以上の行のすべての列を取り出してください。",
      ...PRODUCTS,
      answer: `CREATE VIEW drinks AS SELECT name, price FROM products WHERE category = '飲み物';
SELECT * FROM drinks WHERE price >= 150;`,
      // A table made from the same SELECT keeps the old prices, and a view that takes only prices of 150 or more, which
      // the statement asks of the SELECT from the view, shows no rows.
      checks: ['UPDATE products SET price = 100;\nSELECT * FROM drinks;'],
      requiredSyntax: [{ pattern: String.raw`\bFROM\s+DRINKS\b`, label: 'FROM drinks' }],
    },
    {
      id: 'view-category-stock',
      kind: 'writeSql',
      title: '集計のビュー',
      dialect: 'postgresql',
      statement:
        '商品の表 products の分類 category ごとの在庫 stock の合計を、列 category と total にして取り出すビュー category_stock を作り、そのビューから合計が 20 以上の行のすべての列を取り出してください。',
      ...PRODUCTS,
      answer: `CREATE VIEW category_stock AS SELECT category, SUM(stock) AS total FROM products GROUP BY category;
SELECT * FROM category_stock WHERE total >= 20;`,
      columnNames: true,
      checks: ['UPDATE products SET stock = 1;\nSELECT * FROM category_stock;'],
      requiredSyntax: [{ pattern: String.raw`\bFROM\s+CATEGORY_STOCK\b`, label: 'FROM category_stock' }],
    },
    {
      id: 'transaction-commit',
      kind: 'writeSql',
      title: '値下げを確定する',
      dialect: 'postgresql',
      statement:
        '商品の表 products で、在庫 stock が 20 個以上の商品の価格 price を 20 円ずつ下げてください。BEGIN でトランザクションを始め、UPDATE の後に COMMIT で確定します。',
      ...PRODUCTS,
      answer: `BEGIN;
UPDATE products SET price = price - 20 WHERE stock >= 20;
COMMIT;`,
      checks: ['ROLLBACK;\nSELECT * FROM products;'],
      requiredSyntax: [
        {
          // One transaction, so nothing between its ends may end it.
          pattern: String.raw`\bBEGIN\b(?:(?!\b(?:COMMIT|ROLLBACK)\b)[\s\S])*\bUPDATE\b(?:(?!\bROLLBACK\b)[\s\S])*?\bCOMMIT\b`,
          label: 'BEGIN、UPDATE、COMMIT の順',
        },
      ],
    },
  ],
};
