import type { SqlLesson } from '../lesson';
import { EXPENSES, RENTALS, RENTALS_WITH_LOOKALIKES, SONGS } from './tables';

export const lesson11: SqlLesson = {
  title: '副問い合わせ',
  topics: 'WHERE や FROM の中の SELECT・NOT IN・EXISTS',
  problems: [
    {
      id: 'subquery-over-food-average',
      kind: 'chooseTable',
      title: '食費の平均と比べる',
      dialect: 'sqlite',
      statement: '家計簿の表 expenses に、次の SQL を実行します。',
      ...EXPENSES,
      answer: `SELECT item, amount FROM expenses
WHERE amount > (SELECT AVG(amount) FROM expenses WHERE category = '食費');`,
      mistakes: [
        `SELECT item, amount FROM expenses
WHERE amount < (SELECT AVG(amount) FROM expenses WHERE category = '食費');`,
        'SELECT item, amount FROM expenses WHERE amount > (SELECT AVG(amount) FROM expenses);',
        `SELECT item, amount FROM expenses
WHERE category = '食費' AND amount > (SELECT AVG(amount) FROM expenses WHERE category = '食費');`,
      ],
    },
    {
      id: 'subquery-no-long-rentals',
      kind: 'chooseTable',
      title: '長く借りたことのない利用者',
      dialect: 'sqlite',
      statement: '貸し自転車の利用者の表 riders、自転車の表 bikes、貸出の表 rentals に、次の SQL を実行します。',
      ...RENTALS,
      answer: 'SELECT name FROM riders WHERE id NOT IN (SELECT rider_id FROM rentals WHERE hours >= 3);',
      mistakes: [
        'SELECT name FROM riders WHERE id IN (SELECT rider_id FROM rentals WHERE hours >= 3);',
        'SELECT name FROM riders WHERE id NOT IN (SELECT rider_id FROM rentals);',
        'SELECT name FROM riders;',
      ],
    },
    {
      id: 'subquery-longer-than-song',
      kind: 'writeSql',
      title: 'Blue Sky より長い曲',
      dialect: 'sqlite',
      statement:
        "曲の表 songs から、曲名 title が 'Blue Sky' の曲より長い曲の曲名 title と長さ seconds を取り出してください。Blue Sky の長さは、副問い合わせを使って求めます。",
      ...SONGS,
      answer: `SELECT title, seconds FROM songs
WHERE seconds > (SELECT seconds FROM songs WHERE title = 'Blue Sky');`,
      requiredSyntax: [{ pattern: String.raw`\(\s*SELECT\b`, label: 'Blue Sky の長さを求める副問い合わせ' }],
    },
    {
      id: 'subquery-exists-long-rental',
      kind: 'writeSql',
      title: '4 時間以上借りられた自転車',
      dialect: 'sqlite',
      statement:
        '自転車の表 bikes から、4 時間以上の貸出が貸出の表 rentals に 1 つでもある自転車の名前 name と種類 kind を、EXISTS を使って取り出してください。貸出の時間は hours です。',
      ...RENTALS_WITH_LOOKALIKES,
      answer:
        'SELECT name, kind FROM bikes b WHERE EXISTS (SELECT * FROM rentals t WHERE t.bike_id = b.id AND t.hours >= 4);',
      requiredSyntax: [{ pattern: String.raw`\bEXISTS\s*\(`, label: 'EXISTS' }],
    },
    {
      id: 'subquery-average-of-totals',
      kind: 'writeSql',
      title: '分類の合計の平均',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses の分類 category ごとの金額 amount の合計を求める副問い合わせを FROM に書き、その合計の平均を求めてください。合計の列に total のような別名を付けると、外側の SELECT で使えます。',
      schema: EXPENSES.schema,
      datasets: [
        ...EXPENSES.datasets,
        // Two categories have the same total, which DISTINCT merges.
        `INSERT INTO expenses VALUES
  (1, '米粉', '食費', 500, '2026-04-02', NULL),
  (2, '味噌', '食費', 700, '2026-04-09', NULL),
  (3, '回数券', '交通費', 1200, '2026-05-06', NULL),
  (4, '雑誌', '趣味', 300, '2026-05-18', NULL);`,
      ],
      answer:
        'SELECT AVG(total) FROM (SELECT category, SUM(amount) AS total FROM expenses GROUP BY category) AS totals;',
      requiredSyntax: [{ pattern: String.raw`\bFROM\s*\([\s(]*(?:SELECT|WITH)\b`, label: 'FROM に書いた副問い合わせ' }],
    },
  ],
};
