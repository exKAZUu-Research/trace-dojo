// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { EXPENSES, SONGS } from './tables';

export const lesson04: SqlLesson = {
  title: '並べ替えと件数',
  topics: 'ORDER BY・DESC・NULLS LAST・LIMIT・OFFSET・DISTINCT',
  problems: [
    {
      id: 'order-ratings-nulls-last',
      kind: 'chooseTable',
      title: 'NULL を最後に並べる',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。SQLite は、並べ替えるときに NULL をどの値よりも小さいものとして扱いますが、NULLS LAST を付けると NULL を最後に並べます。',
      ...SONGS,
      answer: 'SELECT title, rating FROM songs ORDER BY rating NULLS LAST, id;',
      mistakes: [
        'SELECT title, rating FROM songs ORDER BY rating, id;',
        'SELECT title, rating FROM songs ORDER BY rating DESC, id;',
        'SELECT title, rating FROM songs WHERE rating IS NOT NULL ORDER BY rating, id;',
      ],
    },
    {
      id: 'limit-minus-one',
      kind: 'chooseTable',
      title: 'LIMIT -1 と OFFSET',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses に、次の SQL を実行します。SQLite では OFFSET だけを書くことはできませんが、LIMIT に -1 を書くと、取り出す行数を制限しません。',
      ...EXPENSES,
      answer: 'SELECT item, amount FROM expenses ORDER BY amount LIMIT -1 OFFSET 3;',
      mistakes: [
        'SELECT item, amount FROM expenses ORDER BY amount LIMIT 3;',
        'SELECT item, amount FROM expenses ORDER BY amount LIMIT 3 OFFSET 3;',
        'SELECT item, amount FROM expenses ORDER BY amount DESC LIMIT -1 OFFSET 3;',
      ],
    },
    {
      id: 'order-by-newest',
      kind: 'writeSql',
      title: '新しい順の家計簿',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、使った日 spent_on、品名 item、金額 amount を、この列の順に、使った日の新しい順に取り出してください。',
      ...EXPENSES,
      answer: 'SELECT spent_on, item, amount FROM expenses ORDER BY spent_on DESC;',
    },
    {
      id: 'limit-third-longest',
      kind: 'writeSql',
      title: '3 番目に長い曲',
      dialect: 'sqlite',
      statement:
        '曲の表 songs の曲を長さ seconds の長い順に並べ、3 番目の 1 曲だけの曲名 title と長さ seconds を取り出してください。',
      ...SONGS,
      answer: 'SELECT title, seconds FROM songs ORDER BY seconds DESC LIMIT 1 OFFSET 2;',
    },
    {
      id: 'distinct-artists',
      kind: 'writeSql',
      title: '評価の高い曲がある歌手',
      dialect: 'sqlite',
      statement: '曲の表 songs から、評価 rating が 4 以上の曲がある歌手 artist を、重複なしで取り出してください。',
      ...SONGS,
      answer: 'SELECT DISTINCT artist FROM songs WHERE rating >= 4;',
    },
  ],
};
