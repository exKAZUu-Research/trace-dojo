// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { EXPENSES, SONGS } from './tables';

export const lesson02: SqlLesson = {
  title: '条件で行を絞る',
  topics: 'WHERE・比較演算子（=・<>・<・<=・>・>=）・文字列で入れた日付の比較',
  problems: [
    {
      id: 'where-amount-over',
      kind: 'chooseTable',
      title: '金額で絞る',
      dialect: 'sqlite',
      statement: '家計簿の表 expenses に、次の SQL を実行します。',
      ...EXPENSES,
      answer: 'SELECT item, amount FROM expenses WHERE amount > 1000;',
      mistakes: [
        'SELECT item, amount FROM expenses WHERE amount >= 1000;',
        'SELECT item, amount FROM expenses WHERE amount < 1000;',
        'SELECT item, amount FROM expenses WHERE amount <= 1000;',
      ],
    },
    {
      id: 'where-not-food',
      kind: 'chooseTable',
      title: '食費以外の支出',
      dialect: 'sqlite',
      statement: '家計簿の表 expenses に、次の SQL を実行します。',
      ...EXPENSES,
      answer: "SELECT item, category FROM expenses WHERE category <> '食費';",
      mistakes: [
        "SELECT item, category FROM expenses WHERE category = '食費';",
        "SELECT item, category FROM expenses WHERE category = '日用品';",
        'SELECT item, category FROM expenses;',
      ],
    },
    {
      id: 'where-within-four-minutes',
      kind: 'writeSql',
      title: '4 分以内の曲',
      dialect: 'sqlite',
      statement:
        '曲の表 songs から、長さ seconds が 240 秒以下の曲の、曲名 title と長さ seconds を取り出してください。',
      ...SONGS,
      answer: 'SELECT title, seconds FROM songs WHERE seconds <= 240;',
    },
    {
      id: 'where-spent-since-may',
      kind: 'writeSql',
      title: '5 月 1 日以降の支出',
      dialect: 'sqlite',
      statement:
        "家計簿の表 expenses から、使った日 spent_on が 2026 年 5 月 1 日か、それより後の支出の品名 item と使った日 spent_on を取り出してください。SQLite には日付専用の型がないので、日付を '2026-05-01' のような文字列で入れています。この形の文字列は、日付の早い順と同じ順に比べられます。",
      ...EXPENSES,
      answer: "SELECT item, spent_on FROM expenses WHERE spent_on >= '2026-05-01';",
    },
    {
      id: 'where-best-rating',
      kind: 'writeSql',
      title: '評価が 5 の曲',
      dialect: 'sqlite',
      statement: '曲の表 songs から、評価 rating が 5 の曲の、すべての列を取り出してください。',
      ...SONGS,
      answer: 'SELECT * FROM songs WHERE rating = 5;',
    },
  ],
};
