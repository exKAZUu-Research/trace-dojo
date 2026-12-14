// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { PRODUCTS } from './tables';

export const lesson13: SqlLesson = {
  title: 'データを変える',
  topics: 'INSERT・UPDATE・DELETE',
  problems: [
    {
      id: 'update-sweets',
      kind: 'chooseTable',
      title: '値上げ',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: "UPDATE products SET price = price + 50 WHERE category = '菓子';",
      mistakes: [
        'UPDATE products SET price = price + 50;',
        "UPDATE products SET price = 50 WHERE category = '菓子';",
        "UPDATE products SET price = price + 50 WHERE category <> '菓子';",
      ],
    },
    {
      id: 'delete-sold-out',
      kind: 'chooseTable',
      title: '売り切れの商品を消す',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'DELETE FROM products WHERE stock = 0;',
      mistakes: [
        'DELETE FROM products WHERE stock <> 0;',
        'DELETE FROM products;',
        'DELETE FROM products WHERE stock < 10;',
      ],
    },
    {
      id: 'insert-product',
      kind: 'writeSql',
      title: '商品を加える',
      dialect: 'postgresql',
      statement:
        "商品の表 products に、id が 10、名前 name が 'カステラ'、分類 category が '菓子'、価格 price が 300、在庫 stock が 6 の商品を加えてください。",
      ...PRODUCTS,
      answer: "INSERT INTO products VALUES (10, 'カステラ', '菓子', 300, 6);",
    },
    {
      id: 'update-restock',
      kind: 'writeSql',
      title: '入荷',
      dialect: 'postgresql',
      statement: '商品の表 products で、在庫 stock が 10 個より少ない商品の在庫を、それぞれ 10 個増やしてください。',
      ...PRODUCTS,
      answer: 'UPDATE products SET stock = stock + 10 WHERE stock < 10;',
    },
    {
      id: 'delete-drinks',
      kind: 'writeSql',
      title: '飲み物をやめる',
      dialect: 'postgresql',
      statement: "商品の表 products から、分類 category が '飲み物' の商品をすべて消してください。",
      ...PRODUCTS,
      answer: "DELETE FROM products WHERE category = '飲み物';",
    },
  ],
};
