import type { SqlLesson } from '../lesson';
import { BOOKSTORE, MEMBERS, PRODUCTS } from './tables';

export const lesson12: SqlLesson = {
  title: '場合分けと名前付きの問い合わせ',
  topics: 'CASE・WITH',
  problems: [
    {
      id: 'case-price-class',
      kind: 'chooseTable',
      title: '価格で分ける',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: "SELECT name, CASE WHEN price >= 250 THEN '高い' ELSE '安い' END AS price_class FROM products;",
      mistakes: [
        "SELECT name, CASE WHEN price > 250 THEN '高い' ELSE '安い' END AS price_class FROM products;",
        "SELECT name, CASE WHEN price >= 250 THEN '安い' ELSE '高い' END AS price_class FROM products;",
        "SELECT name, CASE WHEN price >= 250 THEN '高い' END AS price_class FROM products;",
      ],
    },
    {
      id: 'with-expensive',
      kind: 'chooseTable',
      title: '名前を付けた問い合わせ',
      dialect: 'postgresql',
      statement:
        '商品の表 products に、次の SQL を実行します。WITH は、問い合わせに名前を付けて、後の SELECT で表のように使えるようにします。',
      ...PRODUCTS,
      answer: `WITH expensive AS (SELECT * FROM products WHERE price >= 150)
SELECT category, COUNT(*) FROM expensive GROUP BY category;`,
      mistakes: [
        `WITH expensive AS (SELECT * FROM products WHERE price < 150)
SELECT category, COUNT(*) FROM expensive GROUP BY category;`,
        `WITH expensive AS (SELECT * FROM products WHERE price >= 150)
SELECT category, COUNT(*) FROM products GROUP BY category;`,
        `WITH expensive AS (SELECT * FROM products WHERE price >= 150)
SELECT category, SUM(stock) FROM expensive GROUP BY category;`,
      ],
    },
    {
      id: 'case-stock-status',
      kind: 'writeSql',
      title: '在庫の状態',
      dialect: 'postgresql',
      statement:
        "商品の表 products から、商品の名前 name と在庫の状態を取り出してください。在庫の状態は、在庫 stock が 0 なら '売り切れ'、10 未満なら '残りわずか'、それ以外なら '在庫あり' とします。在庫の状態の列の名前は status にします。",
      ...PRODUCTS,
      answer: `SELECT name,
  CASE WHEN stock = 0 THEN '売り切れ' WHEN stock < 10 THEN '残りわずか' ELSE '在庫あり' END AS status
FROM products;`,
      columnNames: true,
    },
    {
      id: 'case-area',
      kind: 'writeSql',
      title: '市を地方に分ける',
      dialect: 'postgresql',
      statement:
        "会員の表 members から、会員の名前 name と地方を取り出してください。地方は、市 city が '東京' なら '関東'、'大阪' なら '関西'、それ以外なら 'その他' とします。地方の列の名前は area にします。",
      ...MEMBERS,
      answer:
        "SELECT name, CASE city WHEN '東京' THEN '関東' WHEN '大阪' THEN '関西' ELSE 'その他' END AS area FROM members;",
      columnNames: true,
    },
    {
      id: 'with-totals',
      kind: 'writeSql',
      title: '顧客ごとの冊数',
      dialect: 'postgresql',
      statement:
        '注文の表 orders から顧客 customer_id ごとの数量 quantity の合計を求める問い合わせに WITH で名前を付け、それを顧客の表 customers とつないで、顧客の名前 name と冊数の合計を取り出してください。冊数の合計の列の名前は total にします。注文のない顧客は含めません。',
      ...BOOKSTORE,
      answer: `WITH totals AS (SELECT customer_id, SUM(quantity) AS total FROM orders GROUP BY customer_id)
SELECT c.name, t.total FROM totals t JOIN customers c ON t.customer_id = c.id;`,
      columnNames: true,
      requiredSyntax: [{ pattern: String.raw`\bWITH\b`, label: 'WITH で名前を付けた問い合わせ' }],
    },
  ],
};
