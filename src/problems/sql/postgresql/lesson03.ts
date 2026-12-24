// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { MEMBERS, PRODUCTS } from './tables';

export const lesson03: SqlLesson = {
  title: '条件を組み合わせる',
  topics: 'AND・OR・NOT・IN・BETWEEN・LIKE・IS NULL',
  problems: [
    {
      id: 'and-cheap-fruits',
      kind: 'chooseTable',
      title: 'AND で組み合わせる',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: "SELECT name FROM products WHERE category = '果物' AND price < 200;",
      mistakes: [
        "SELECT name FROM products WHERE category = '果物' OR price < 200;",
        "SELECT name FROM products WHERE category = '果物' AND price >= 200;",
        "SELECT name FROM products WHERE NOT category = '果物' AND price < 200;",
      ],
    },
    {
      id: 'is-null-email',
      kind: 'chooseTable',
      title: 'NULL の行を探す',
      dialect: 'postgresql',
      statement: '会員の表 members に、次の SQL を実行します。値がないことを表す NULL に気を付けましょう。',
      ...MEMBERS,
      answer: 'SELECT name FROM members WHERE email IS NULL;',
      mistakes: [
        'SELECT name FROM members WHERE email IS NOT NULL;',
        'SELECT name FROM members WHERE email = NULL;',
        'SELECT name FROM members;',
      ],
    },
    {
      id: 'between-price',
      kind: 'writeSql',
      title: '価格が 100 円から 200 円',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、価格 price が 100 円以上 200 円以下の商品の名前 name と価格 price を、BETWEEN を使って取り出してください。',
      ...PRODUCTS,
      answer: 'SELECT name, price FROM products WHERE price BETWEEN 100 AND 200;',
      requiredSyntax: [{ pattern: String.raw`\bBETWEEN\b`, label: 'BETWEEN' }],
    },
    {
      id: 'in-cities',
      kind: 'writeSql',
      title: '東京か大阪の会員',
      dialect: 'postgresql',
      statement:
        "会員の表 members から、住んでいる市 city が '東京' か '大阪' の会員の名前 name と市 city を、IN を使って取り出してください。",
      ...MEMBERS,
      answer: "SELECT name, city FROM members WHERE city IN ('東京', '大阪');",
      requiredSyntax: [{ pattern: String.raw`(?<!\bNOT\s+)\bIN\s*\(`, label: 'IN' }],
    },
    {
      id: 'like-name-ends',
      kind: 'writeSql',
      title: '名前が「藤」で終わる会員',
      dialect: 'postgresql',
      statement:
        '会員の表 members から、名前 name が「藤」で終わる会員の名前 name を、LIKE を使って取り出してください。% は 0 文字以上の任意の文字列を表します。',
      ...MEMBERS,
      answer: "SELECT name FROM members WHERE name LIKE '%藤';",
      requiredSyntax: [{ pattern: String.raw`\bLIKE\b`, label: 'LIKE' }],
    },
  ],
};
