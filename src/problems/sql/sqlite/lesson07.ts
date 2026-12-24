// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { EXPENSES, SONGS } from './tables';

export const lesson07: SqlLesson = {
  title: 'グループごとに集計する',
  topics: 'GROUP BY・HAVING・STRFTIME・MAX と並べる列',
  problems: [
    {
      id: 'group-by-month',
      kind: 'chooseTable',
      title: '月ごとの支出',
      dialect: 'sqlite',
      statement:
        "家計簿の表 expenses に、次の SQL を実行します。STRFTIME('%Y-%m', 日付) は、日付から年と月を取り出した文字列を返します。",
      ...EXPENSES,
      answer: "SELECT STRFTIME('%Y-%m', spent_on) AS month, SUM(amount) FROM expenses GROUP BY month;",
      mistakes: [
        "SELECT STRFTIME('%Y', spent_on) AS month, SUM(amount) FROM expenses GROUP BY month;",
        "SELECT STRFTIME('%Y-%m', spent_on) AS month, COUNT(*) FROM expenses GROUP BY month;",
        "SELECT STRFTIME('%Y-%m', spent_on) AS month, SUM(amount) FROM expenses GROUP BY spent_on;",
      ],
    },
    {
      id: 'having-longest-song',
      kind: 'chooseTable',
      title: '一番長い曲でグループを絞る',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。WHERE は集計する前の行を絞り、HAVING は集計した後のグループを絞ります。',
      ...SONGS,
      answer: 'SELECT artist, MAX(seconds) FROM songs GROUP BY artist HAVING MAX(seconds) < 300;',
      mistakes: [
        'SELECT artist, MAX(seconds) FROM songs WHERE seconds < 300 GROUP BY artist;',
        'SELECT artist, MAX(seconds) FROM songs GROUP BY artist HAVING MAX(seconds) >= 300;',
        'SELECT artist, MAX(seconds) FROM songs GROUP BY artist;',
      ],
    },
    {
      id: 'group-by-sum-order',
      kind: 'writeSql',
      title: '支出の多い分類から',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、分類 category ごとに、分類と金額 amount の合計を、合計の大きい順に取り出してください。',
      ...EXPENSES,
      answer: 'SELECT category, SUM(amount) FROM expenses GROUP BY category ORDER BY SUM(amount) DESC;',
    },
    {
      id: 'having-ten-minutes',
      kind: 'writeSql',
      title: '合わせて 10 分以上の歌手',
      dialect: 'sqlite',
      statement:
        '曲の表 songs から、曲の長さ seconds の合計が 600 秒以上の歌手 artist について、歌手、曲の数、長さの合計を、この順に取り出してください。',
      ...SONGS,
      answer: 'SELECT artist, COUNT(*), SUM(seconds) FROM songs GROUP BY artist HAVING SUM(seconds) >= 600;',
    },
    {
      id: 'most-expensive-by-category',
      kind: 'writeSql',
      title: '分類ごとの一番高い買い物',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、分類 category ごとに、分類、金額 amount が最も大きい支出の品名 item、その金額を、この順に取り出してください。SQLite では、GROUP BY でも、MAX と並べて書いた列は最大の値がある行の値になります。',
      ...EXPENSES,
      answer: 'SELECT category, item, MAX(amount) FROM expenses GROUP BY category;',
    },
  ],
};
