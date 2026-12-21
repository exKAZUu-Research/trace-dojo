// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { PRODUCTS } from './tables';

export const lesson04: SqlLesson = {
  title: '並べ替えと件数',
  topics: 'ORDER BY・ASC・DESC・LIMIT・OFFSET・DISTINCT',
  problems: [
    {
      id: 'order-by-limit',
      kind: 'chooseTable',
      title: '並べ替えて件数を絞る',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT name, price FROM products ORDER BY price DESC LIMIT 3;',
      mistakes: [
        'SELECT name, price FROM products ORDER BY price LIMIT 3;',
        'SELECT name, price FROM products ORDER BY price DESC;',
        'SELECT name, price FROM products ORDER BY price DESC LIMIT 3 OFFSET 1;',
      ],
    },
    {
      id: 'distinct-categories',
      kind: 'chooseTable',
      title: '重複を除いた分類',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT DISTINCT category FROM products WHERE stock >= 10;',
      mistakes: [
        'SELECT category FROM products WHERE stock >= 10;',
        'SELECT DISTINCT category FROM products;',
        'SELECT DISTINCT category, name FROM products WHERE stock >= 10;',
      ],
    },
    {
      id: 'order-by-stock',
      kind: 'writeSql',
      title: '在庫の少ない順',
      dialect: 'postgresql',
      statement: '商品の表 products から、商品の名前 name と在庫 stock を、在庫の少ない順に取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT name, stock FROM products ORDER BY stock;',
    },
    {
      id: 'order-by-price-limit',
      kind: 'writeSql',
      title: '高い商品を 2 つ',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、価格 price の高い順に 2 つの商品の名前 name と価格 price を取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT name, price FROM products ORDER BY price DESC LIMIT 2;',
    },
    {
      id: 'order-by-offset',
      kind: 'writeSql',
      title: '3 番目に安い商品から',
      dialect: 'postgresql',
      statement:
        '商品の表 products の商品を価格 price の安い順に並べ、3 番目に安い商品から 3 つの商品の名前 name と価格 price を取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT name, price FROM products ORDER BY price LIMIT 3 OFFSET 2;',
    },
  ],
};
