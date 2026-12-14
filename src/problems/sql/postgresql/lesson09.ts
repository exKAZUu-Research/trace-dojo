// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { BOOKSTORE } from './tables';

export const lesson09: SqlLesson = {
  title: '外部結合と 3 つの表',
  topics: 'LEFT JOIN・3 つの表の結合',
  problems: [
    {
      id: 'left-join-customers',
      kind: 'chooseTable',
      title: '注文のない顧客も残す',
      dialect: 'postgresql',
      statement: '書店の顧客の表 customers、本の表 books、注文の表 orders に、次の SQL を実行します。',
      ...BOOKSTORE,
      answer: 'SELECT c.name, o.id FROM customers c LEFT JOIN orders o ON o.customer_id = c.id;',
      mistakes: [
        'SELECT c.name, o.id FROM customers c JOIN orders o ON o.customer_id = c.id;',
        'SELECT c.name, o.id FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.quantity >= 2;',
        'SELECT c.name, o.id FROM customers c LEFT JOIN orders o ON o.customer_id = c.id WHERE o.id IS NULL;',
      ],
    },
    {
      id: 'join-three-tables',
      kind: 'chooseTable',
      title: '3 つの表をつなぐ',
      dialect: 'postgresql',
      statement: '書店の顧客の表 customers、本の表 books、注文の表 orders に、次の SQL を実行します。',
      ...BOOKSTORE,
      answer: `SELECT c.name, b.title
FROM orders o
JOIN customers c ON o.customer_id = c.id
JOIN books b ON o.book_id = b.id;`,
      mistakes: [
        `SELECT c.name, b.title
FROM orders o
JOIN customers c ON o.customer_id = c.id
JOIN books b ON o.customer_id = b.id;`,
        `SELECT c.name, b.title
FROM orders o
JOIN customers c ON o.customer_id = c.id
JOIN books b ON o.id = b.id;`,
        'SELECT c.name, b.title FROM customers c JOIN books b ON c.id = b.id;',
      ],
    },
    {
      id: 'left-join-quantity',
      kind: 'writeSql',
      title: 'すべての顧客と注文の数量',
      dialect: 'postgresql',
      statement:
        '顧客の表 customers のすべての顧客について、顧客の名前 name と、その顧客の注文の数量 quantity を取り出してください。注文のない顧客は、数量を NULL にして 1 行で取り出します。',
      ...BOOKSTORE,
      answer: 'SELECT c.name, o.quantity FROM customers c LEFT JOIN orders o ON o.customer_id = c.id;',
    },
    {
      id: 'left-join-no-orders',
      kind: 'writeSql',
      title: '注文していない顧客',
      dialect: 'postgresql',
      statement:
        '顧客の表 customers と注文の表 orders を LEFT JOIN でつないで、一度も注文していない顧客の名前 name を取り出してください。',
      ...BOOKSTORE,
      answer: 'SELECT c.name FROM customers c LEFT JOIN orders o ON o.customer_id = c.id WHERE o.id IS NULL;',
    },
    {
      id: 'join-three-quantity',
      kind: 'writeSql',
      title: '誰が何を何冊',
      dialect: 'postgresql',
      statement:
        '注文の表 orders に顧客の表 customers と本の表 books をつないで、注文ごとに、顧客の名前 name、本の題名 title、数量 quantity を、この順に取り出してください。',
      ...BOOKSTORE,
      answer: `SELECT c.name, b.title, o.quantity
FROM orders o
JOIN customers c ON o.customer_id = c.id
JOIN books b ON o.book_id = b.id;`,
    },
  ],
};
