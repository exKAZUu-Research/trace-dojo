import type { SqlLesson } from '../lesson';
import { MEMBERS, PRODUCTS } from './tables';

export const lesson07: SqlLesson = {
  title: 'グループごとに集計する',
  topics: 'GROUP BY・HAVING',
  problems: [
    {
      id: 'group-by-count',
      kind: 'chooseTable',
      title: 'グループごとに集計する',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT category, COUNT(*) FROM products GROUP BY category;',
      mistakes: [
        'SELECT category, SUM(stock) FROM products GROUP BY category;',
        'SELECT category, COUNT(*) FROM products WHERE price >= 150 GROUP BY category;',
        'SELECT category, MAX(price) FROM products GROUP BY category;',
      ],
    },
    {
      id: 'having-sum',
      kind: 'chooseTable',
      title: 'グループを絞る',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。WHERE と HAVING の違いに気を付けましょう。',
      ...PRODUCTS,
      answer: 'SELECT category, SUM(stock) FROM products GROUP BY category HAVING SUM(stock) >= 20;',
      mistakes: [
        'SELECT category, SUM(stock) FROM products GROUP BY category HAVING SUM(stock) < 20;',
        'SELECT category, SUM(stock) FROM products GROUP BY category;',
        'SELECT category, SUM(stock) FROM products WHERE stock >= 20 GROUP BY category;',
      ],
    },
    {
      id: 'group-by-max',
      kind: 'writeSql',
      title: '分類ごとの最高価格',
      dialect: 'postgresql',
      statement: '商品の表 products から、分類 category ごとに、分類と価格 price の最大値を取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT category, MAX(price) FROM products GROUP BY category;',
    },
    {
      id: 'group-by-city',
      kind: 'writeSql',
      title: '市ごとの会員の数',
      dialect: 'postgresql',
      statement: '会員の表 members から、市 city ごとに、市と会員の数を取り出してください。',
      ...MEMBERS,
      answer: 'SELECT city, COUNT(*) FROM members GROUP BY city;',
    },
    {
      id: 'having-count',
      kind: 'writeSql',
      title: '商品が 2 つ以上ある分類',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、商品が 2 つ以上ある分類 category について、分類と商品の数を取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT category, COUNT(*) FROM products GROUP BY category HAVING COUNT(*) >= 2;',
    },
  ],
};
