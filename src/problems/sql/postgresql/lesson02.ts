// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { PRODUCTS } from './tables';

export const lesson02: SqlLesson = {
  title: '条件で行を絞る',
  topics: 'WHERE・比較演算子（=・<>・<・<=・>・>=）',
  problems: [
    {
      id: 'where-price-at-least',
      kind: 'chooseTable',
      title: '価格が 150 円以上',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT name, price FROM products WHERE price >= 150;',
      mistakes: [
        'SELECT name, price FROM products WHERE price > 150;',
        'SELECT name, price FROM products WHERE price <= 150;',
        'SELECT name, price FROM products WHERE price < 150;',
      ],
    },
    {
      id: 'where-in-stock',
      kind: 'chooseTable',
      title: '在庫が 0 ではない',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT name, stock FROM products WHERE stock <> 0;',
      mistakes: [
        'SELECT name, stock FROM products WHERE stock = 0;',
        'SELECT name, stock FROM products WHERE stock > 10;',
        'SELECT name, stock FROM products;',
      ],
    },
    {
      id: 'where-price-200-or-more',
      kind: 'writeSql',
      title: '200 円以上の商品',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、価格 price が 200 円以上の商品の名前 name と価格 price を取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT name, price FROM products WHERE price >= 200;',
    },
    {
      id: 'where-stock-below-10',
      kind: 'writeSql',
      title: '在庫が 10 個未満の商品',
      dialect: 'postgresql',
      statement: '商品の表 products から、在庫 stock が 10 個より少ない商品の、すべての列を取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT * FROM products WHERE stock < 10;',
    },
    {
      id: 'where-category-drinks',
      kind: 'writeSql',
      title: '飲み物だけ',
      dialect: 'postgresql',
      statement:
        "商品の表 products から、分類 category が '飲み物' の商品の名前 name と価格 price を取り出してください。文字列は ' で囲みます。",
      ...PRODUCTS,
      answer: "SELECT name, price FROM products WHERE category = '飲み物';",
    },
  ],
};
