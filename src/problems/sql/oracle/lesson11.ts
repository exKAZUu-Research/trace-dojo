import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES, RENTALS } from './tables';

export const lesson11: SqlLesson = {
  title: '副問い合わせ',
  topics: 'WHERE や FROM の中の SELECT・IN・DUAL・ROWNUM',
  problems: [
    {
      id: 'subquery-younger-than',
      kind: 'chooseTable',
      title: 'ハナの誕生日と比べる',
      dialect: 'oracle',
      statement: '動物園の動物の表 animals に、次の SQL を実行します。日付は、後の日ほど大きい値として扱われます。',
      ...ANIMALS,
      answer: `SELECT name, born_on FROM animals
WHERE born_on > (SELECT born_on FROM animals WHERE name = 'ハナ');`,
      mistakes: [
        `SELECT name, born_on FROM animals
WHERE born_on < (SELECT born_on FROM animals WHERE name = 'ハナ');`,
        `SELECT name, born_on FROM animals
WHERE born_on >= (SELECT born_on FROM animals WHERE name = 'ハナ');`,
        `SELECT name, born_on FROM animals
WHERE born_on = (SELECT born_on FROM animals WHERE name = 'ハナ');`,
      ],
    },
    {
      id: 'subquery-from-dual',
      kind: 'chooseTable',
      title: 'DUAL から取り出す',
      dialect: 'oracle',
      statement:
        '貸し自転車の利用者の表 riders、自転車の表 bikes、貸し出しの表 rentals がある所で、次の SQL を実行します。DUAL は、Oracle が用意している 1 行だけの表で、計算した値を 1 行で取り出すときに使います。',
      ...RENTALS,
      answer: `SELECT (SELECT COUNT(*) FROM riders) AS riders, (SELECT COUNT(*) FROM rentals) AS rentals
FROM dual;`,
      mistakes: [
        `SELECT (SELECT COUNT(*) FROM rentals) AS riders, (SELECT COUNT(*) FROM riders) AS rentals
FROM dual;`,
        `SELECT (SELECT COUNT(*) FROM riders) AS riders, (SELECT COUNT(*) FROM rentals) AS rentals
FROM riders;`,
        `SELECT (SELECT COUNT(*) FROM riders) AS riders, (SELECT SUM(hours) FROM rentals) AS rentals
FROM dual;`,
      ],
    },
    {
      id: 'subquery-long-rented-bikes',
      kind: 'writeSql',
      title: '長く借りられたことのある自転車',
      dialect: 'oracle',
      statement:
        '自転車の表 bikes から、貸し出しの表 rentals に 3 時間以上（hours が 3 以上）の貸し出しがある自転車の、名前 name と 1 時間の料金 fee を、IN と副問い合わせを使って取り出してください。',
      ...RENTALS,
      answer: 'SELECT name, fee FROM bikes WHERE id IN (SELECT bike_id FROM rentals WHERE hours >= 3);',
      requiredSyntax: [{ pattern: String.raw`(?<!\bNOT\s+)\bIN\s*\(\s*SELECT\b`, label: 'IN と副問い合わせ' }],
    },
    {
      id: 'subquery-top-of-kind',
      kind: 'writeSql',
      title: '種類ごとの一番高い料理',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、同じ種類 kind の中で価格 price が最も高い料理の、種類 kind、名前 name、価格 price を、この順に、副問い合わせを使って取り出してください。(列, 列) IN (SELECT 列, 列 …) と書くと、2 つの列の組を、副問い合わせの行と比べられます。',
      ...DISHES,
      answer: `SELECT kind, name, price FROM dishes
WHERE (kind, price) IN (SELECT kind, MAX(price) FROM dishes GROUP BY kind);`,
      requiredSyntax: [{ pattern: String.raw`\(\s*SELECT\b`, label: '副問い合わせ' }],
    },
    {
      id: 'subquery-rownum',
      kind: 'writeSql',
      title: 'ROWNUM で上位 3 つ',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、価格 price の高い 3 つの料理の名前 name と価格 price を、ROWNUM を使って取り出してください。ROWNUM は、取り出した行に 1 から付く番号です。ORDER BY より先に付くので、並べ替える副問い合わせを FROM に書き、その外側の WHERE で ROWNUM を 3 以下にします。',
      ...DISHES,
      answer: `SELECT name, price
FROM (SELECT name, price FROM dishes ORDER BY price DESC)
WHERE ROWNUM <= 3;`,
      requiredSyntax: [{ pattern: String.raw`\bROWNUM\b`, label: 'ROWNUM' }],
    },
  ],
};
