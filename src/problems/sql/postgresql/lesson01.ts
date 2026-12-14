import type { SqlLesson } from '../lesson';
import { PRODUCTS } from './tables';

export const lesson01: SqlLesson = {
  title: '表から列を取り出す',
  topics: 'SELECT・FROM・*・列の別名',
  problems: [
    {
      id: 'select-name-price',
      kind: 'chooseTable',
      title: '名前と価格',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT name, price FROM products;',
      mistakes: ['SELECT * FROM products;', 'SELECT price, name FROM products;', 'SELECT name, stock FROM products;'],
    },
    {
      id: 'select-with-aliases',
      kind: 'chooseTable',
      title: '列の名前を付け替える',
      dialect: 'postgresql',
      statement: '商品の表 products に、列に別の名前を付ける次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT name AS 商品名, stock AS 在庫 FROM products;',
      columnNames: true,
      mistakes: [
        'SELECT name, stock FROM products;',
        'SELECT stock AS 商品名, name AS 在庫 FROM products;',
        'SELECT name AS 商品名 FROM products;',
      ],
    },
    {
      id: 'select-all-columns',
      kind: 'writeSql',
      title: 'すべての列',
      dialect: 'postgresql',
      statement: '商品の表 products から、すべての列を取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT * FROM products;',
    },
    {
      id: 'select-name-stock',
      kind: 'writeSql',
      title: '名前と在庫',
      dialect: 'postgresql',
      statement: '商品の表 products から、商品の名前 name と在庫 stock を、この順に取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT name, stock FROM products;',
    },
    {
      id: 'select-category-name-aliases',
      kind: 'writeSql',
      title: '分類と名前に別名を付ける',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、分類 category を「分類」、名前 name を「商品名」という列名にして、この順に取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT category AS 分類, name AS 商品名 FROM products;',
      columnNames: true,
    },
  ],
};
