// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { BOOKSTORE } from './tables';

export const lesson08: SqlLesson = {
  title: '表をつなぐ',
  topics: 'INNER JOIN・ON・表の別名',
  problems: [
    {
      id: 'join-customers',
      kind: 'chooseTable',
      title: '注文と顧客をつなぐ',
      dialect: 'postgresql',
      statement:
        '書店の顧客の表 customers、本の表 books、注文の表 orders に、次の SQL を実行します。orders o のように、表に短い別名を付けています。',
      ...BOOKSTORE,
      answer: 'SELECT c.name, o.quantity FROM orders o JOIN customers c ON o.customer_id = c.id;',
      mistakes: [
        'SELECT c.name, o.quantity FROM orders o JOIN customers c ON o.id = c.id;',
        'SELECT c.name, o.quantity FROM orders o JOIN customers c ON o.book_id = c.id;',
        'SELECT c.name, o.quantity FROM orders o, customers c;',
      ],
    },
    {
      id: 'join-where',
      kind: 'chooseTable',
      title: 'つないでから絞る',
      dialect: 'postgresql',
      statement: '書店の顧客の表 customers、本の表 books、注文の表 orders に、次の SQL を実行します。',
      ...BOOKSTORE,
      answer: 'SELECT b.title, o.quantity FROM orders o JOIN books b ON o.book_id = b.id WHERE o.quantity >= 2;',
      mistakes: [
        'SELECT b.title, o.quantity FROM orders o JOIN books b ON o.book_id = b.id;',
        'SELECT b.title, o.quantity FROM orders o JOIN books b ON o.book_id = b.id WHERE o.quantity > 2;',
        'SELECT b.title, o.quantity FROM orders o JOIN books b ON o.customer_id = b.id WHERE o.quantity >= 2;',
      ],
    },
    {
      id: 'join-order-customer',
      kind: 'writeSql',
      title: '注文した顧客の名前',
      dialect: 'postgresql',
      statement:
        '注文の表 orders と顧客の表 customers をつないで、注文の番号 id と、その注文をした顧客の名前 name を、この順に取り出してください。orders の customer_id が customers の id を指しています。',
      ...BOOKSTORE,
      answer: 'SELECT o.id, c.name FROM orders o JOIN customers c ON o.customer_id = c.id;',
    },
    {
      id: 'join-order-book',
      kind: 'writeSql',
      title: '注文された本',
      dialect: 'postgresql',
      statement:
        '注文の表 orders と本の表 books をつないで、注文された本の題名 title、価格 price、注文の数量 quantity を、この順に取り出してください。',
      ...BOOKSTORE,
      answer: 'SELECT b.title, b.price, o.quantity FROM orders o JOIN books b ON o.book_id = b.id;',
    },
    {
      id: 'join-tokyo',
      kind: 'writeSql',
      title: '東京の顧客の注文',
      dialect: 'postgresql',
      statement:
        "注文の表 orders と顧客の表 customers をつないで、市 city が '東京' の顧客の注文について、顧客の名前 name と数量 quantity を取り出してください。",
      ...BOOKSTORE,
      answer: "SELECT c.name, o.quantity FROM orders o JOIN customers c ON o.customer_id = c.id WHERE c.city = '東京';",
    },
  ],
};
