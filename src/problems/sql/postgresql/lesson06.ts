// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { MEMBERS, PRODUCTS } from './tables';

export const lesson06: SqlLesson = {
  title: '集計する',
  topics: 'COUNT・SUM・AVG・MAX・MIN',
  problems: [
    {
      id: 'count-where',
      kind: 'chooseTable',
      title: '条件に合う行を数える',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT COUNT(*) FROM products WHERE stock < 10;',
      mistakes: [
        'SELECT COUNT(*) FROM products;',
        'SELECT SUM(stock) FROM products WHERE stock < 10;',
        'SELECT COUNT(*) FROM products WHERE stock > 10;',
      ],
    },
    {
      id: 'max-min-price',
      kind: 'chooseTable',
      title: '最大と最小',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT MAX(price), MIN(price) FROM products;',
      mistakes: [
        'SELECT MIN(price), MAX(price) FROM products;',
        'SELECT MAX(stock), MIN(stock) FROM products;',
        'SELECT MAX(price), MIN(stock) FROM products;',
      ],
    },
    {
      id: 'sum-stock',
      kind: 'writeSql',
      title: '在庫の合計',
      dialect: 'postgresql',
      statement: '商品の表 products の、在庫 stock の合計を求めてください。',
      ...PRODUCTS,
      answer: 'SELECT SUM(stock) FROM products;',
    },
    {
      id: 'avg-age',
      kind: 'writeSql',
      title: '平均年齢',
      dialect: 'postgresql',
      statement: '会員の表 members の、年齢 age の平均を求めてください。',
      ...MEMBERS,
      answer: 'SELECT AVG(age) FROM members;',
    },
    {
      id: 'count-email',
      kind: 'writeSql',
      title: 'メールアドレスの数',
      dialect: 'postgresql',
      statement:
        '会員の表 members で、メールアドレス email を登録している（email が NULL でない）会員の数を求めてください。COUNT(*) は行を数えますが、COUNT に列を渡すと、その列が NULL の行は数えません。',
      ...MEMBERS,
      answer: 'SELECT COUNT(email) FROM members;',
    },
  ],
};
