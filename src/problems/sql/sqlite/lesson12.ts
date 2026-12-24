// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { EXPENSES, RENTALS_WITH_LOOKALIKES, SONGS } from './tables';

export const lesson12: SqlLesson = {
  title: '場合分けと名前付きの問い合わせ',
  topics: 'IIF・CASE・WITH',
  problems: [
    {
      id: 'iif-song-length',
      kind: 'chooseTable',
      title: 'IIF で分ける',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。IIF は、1 つ目の条件が成り立てば 2 つ目の値を、成り立たなければ 3 つ目の値を返す関数です。',
      ...SONGS,
      answer: "SELECT title, IIF(seconds >= 240, '長い', '短い') AS length FROM songs;",
      mistakes: [
        "SELECT title, IIF(seconds > 240, '長い', '短い') AS length FROM songs;",
        "SELECT title, IIF(seconds >= 240, '短い', '長い') AS length FROM songs;",
        "SELECT title, IIF(seconds >= 240, '長い', NULL) AS length FROM songs;",
      ],
    },
    {
      id: 'with-months',
      kind: 'chooseTable',
      title: '月を取り出した問い合わせに名前を付ける',
      dialect: 'sqlite',
      statement:
        "家計簿の表 expenses に、次の SQL を実行します。WITH は、問い合わせに名前を付けて、後の SELECT で表のように使えるようにします。STRFTIME('%m', 日付) は、日付から月を取り出します。",
      ...EXPENSES,
      answer: `WITH monthly AS (SELECT STRFTIME('%m', spent_on) AS month, amount FROM expenses)
SELECT month, COUNT(*), MAX(amount) FROM monthly GROUP BY month;`,
      mistakes: [
        `WITH monthly AS (SELECT STRFTIME('%m', spent_on) AS month, amount FROM expenses)
SELECT month, COUNT(*), SUM(amount) FROM monthly GROUP BY month;`,
        `WITH monthly AS (SELECT STRFTIME('%m', spent_on) AS month, amount FROM expenses WHERE amount >= 1000)
SELECT month, COUNT(*), MAX(amount) FROM monthly GROUP BY month;`,
        `WITH monthly AS (SELECT STRFTIME('%m', spent_on) AS month, amount FROM expenses)
SELECT month, COUNT(*), MIN(amount) FROM monthly GROUP BY month;`,
      ],
    },
    {
      id: 'case-song-rating',
      kind: 'writeSql',
      title: '曲の評価を言葉にする',
      dialect: 'sqlite',
      statement:
        "曲の表 songs から、曲名 title と評価の言葉を取り出してください。評価の言葉は、評価 rating が NULL なら '未評価'、5 なら 'お気に入り'、3 か 4 なら '好き'、それ以外なら 'ふつう' とします。評価の言葉の列の名前は feeling にします。",
      ...SONGS,
      answer: `SELECT title,
  CASE
    WHEN rating IS NULL THEN '未評価'
    WHEN rating = 5 THEN 'お気に入り'
    WHEN rating >= 3 THEN '好き'
    ELSE 'ふつう'
  END AS feeling
FROM songs;`,
      columnNames: true,
    },
    {
      id: 'sum-food-and-others',
      kind: 'writeSql',
      title: '食費とそれ以外を横に並べる',
      dialect: 'sqlite',
      statement:
        "家計簿の表 expenses から、分類 category が '食費' の支出の金額 amount の合計と、それ以外の支出の金額の合計を、1 行 2 列で、この順に取り出してください。列の名前は、順に food と others にします。IIF や CASE で、合計に入れない行の金額を 0 に置き換えると、SUM で合計できます。",
      ...EXPENSES,
      answer: `SELECT
  SUM(IIF(category = '食費', amount, 0)) AS food,
  SUM(IIF(category = '食費', 0, amount)) AS others
FROM expenses;`,
      columnNames: true,
    },
    {
      id: 'with-rider-hours',
      kind: 'writeSql',
      title: '合わせて 7 時間以上借りた人',
      dialect: 'sqlite',
      statement:
        '貸出の表 rentals から利用者 rider_id ごとの時間 hours の合計を求める問い合わせに WITH で名前を付け、それを利用者の表 riders とつないで、合計が 7 時間以上の利用者の名前 name、地区 area、時間の合計を、この順に取り出してください。時間の合計の列の名前は total にします。',
      ...RENTALS_WITH_LOOKALIKES,
      answer: `WITH totals AS (SELECT rider_id, SUM(hours) AS total FROM rentals GROUP BY rider_id)
SELECT r.name, r.area, t.total
FROM totals t JOIN riders r ON t.rider_id = r.id
WHERE t.total >= 7;`,
      columnNames: true,
      requiredSyntax: [{ pattern: String.raw`\bWITH\b`, label: 'WITH で名前を付けた問い合わせ' }],
    },
  ],
};
