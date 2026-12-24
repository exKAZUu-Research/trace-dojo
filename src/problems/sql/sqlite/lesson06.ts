import type { SqlLesson } from '../lesson';
import { EXPENSES, SONGS } from './tables';

export const lesson06: SqlLesson = {
  title: '集計する',
  topics: 'COUNT・SUM・TOTAL・AVG・MAX',
  problems: [
    {
      id: 'average-skips-null',
      kind: 'chooseTable',
      title: '平均と NULL',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。COUNT や AVG に列を渡すと、その列が NULL の行は、数えることも平均に入れることもしません。',
      ...SONGS,
      answer: 'SELECT COUNT(rating), AVG(rating) FROM songs;',
      mistakes: [
        'SELECT COUNT(*), AVG(rating) FROM songs;',
        'SELECT COUNT(*), SUM(rating) / COUNT(*) FROM songs;',
        'SELECT COUNT(rating), SUM(rating) FROM songs;',
      ],
    },
    {
      id: 'title-of-longest',
      kind: 'chooseTable',
      title: '最大値と、その行の曲名',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。SQLite では、1 つの MAX や MIN と並べてふつうの列を書くと、その列は最大や最小の値がある行の値になります。これは、ほかの多くの DBMS ではエラーになる書き方です。',
      ...SONGS,
      answer: 'SELECT title, MAX(seconds) FROM songs;',
      mistakes: [
        'SELECT title, MIN(seconds) FROM songs;',
        'SELECT MAX(title), MAX(seconds) FROM songs;',
        'SELECT title, seconds FROM songs ORDER BY seconds DESC;',
      ],
    },
    {
      id: 'sum-may-expenses',
      kind: 'writeSql',
      title: '5 月の支出の合計',
      dialect: 'sqlite',
      statement: '家計簿の表 expenses で、2026 年 5 月に使った支出の、金額 amount の合計を求めてください。',
      schema: EXPENSES.schema,
      datasets: [
        ...EXPENSES.datasets,
        // An expense of May in another year.
        `INSERT INTO expenses VALUES
  (1, '傘', '日用品', 1500, '2025-05-20', NULL),
  (2, 'お茶', '食費', 640, '2026-05-08', NULL),
  (3, '地下鉄代', '交通費', 210, '2026-06-03', NULL);`,
      ],
      answer: "SELECT SUM(amount) FROM expenses WHERE spent_on BETWEEN '2026-05-01' AND '2026-05-31';",
    },
    {
      id: 'round-average-seconds',
      kind: 'writeSql',
      title: '曲の長さの平均',
      dialect: 'sqlite',
      statement: '曲の表 songs の、長さ seconds の平均を、ROUND で小数第 1 位までに四捨五入して求めてください。',
      ...SONGS,
      answer: 'SELECT ROUND(AVG(seconds), 1) FROM songs;',
    },
    {
      id: 'total-medical',
      kind: 'writeSql',
      title: '医療費の合計',
      dialect: 'sqlite',
      statement:
        "家計簿の表 expenses で、分類 category が '医療費' の支出の、金額 amount の合計を求めてください。医療費の支出が 1 つもないときは、NULL ではなく 0 にします。合計する行がないとき、SUM は NULL を返しますが、SQLite の TOTAL は 0.0 を返します。",
      ...EXPENSES,
      answer: "SELECT TOTAL(amount) FROM expenses WHERE category = '医療費';",
    },
  ],
};
