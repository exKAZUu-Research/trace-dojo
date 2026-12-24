// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { EXPENSES, SONGS } from './tables';

export const lesson01: SqlLesson = {
  title: '表から列を取り出す',
  topics: 'SELECT・FROM・*・列の別名・" で囲む名前',
  problems: [
    {
      id: 'expense-items',
      kind: 'chooseTable',
      title: '品名と金額',
      dialect: 'sqlite',
      statement: '家計簿の表 expenses に、次の SQL を実行します。',
      ...EXPENSES,
      answer: 'SELECT item, amount FROM expenses;',
      mistakes: [
        'SELECT * FROM expenses;',
        'SELECT amount, item FROM expenses;',
        'SELECT item, category FROM expenses;',
      ],
    },
    {
      id: 'song-aliases',
      kind: 'chooseTable',
      title: '曲の列に別名を付ける',
      dialect: 'sqlite',
      statement: '曲の表 songs に、列に別の名前を付ける次の SQL を実行します。',
      ...SONGS,
      answer: 'SELECT title AS 曲名, seconds AS 秒数 FROM songs;',
      columnNames: true,
      mistakes: [
        'SELECT title, seconds FROM songs;',
        'SELECT seconds AS 曲名, title AS 秒数 FROM songs;',
        'SELECT title AS 曲名 FROM songs;',
      ],
    },
    {
      id: 'song-all-columns',
      kind: 'writeSql',
      title: '曲の表のすべて',
      dialect: 'sqlite',
      statement: '曲の表 songs から、すべての列を取り出してください。',
      ...SONGS,
      answer: 'SELECT * FROM songs;',
    },
    {
      id: 'expense-day-category-amount',
      kind: 'writeSql',
      title: '日付・分類・金額',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、使った日 spent_on、分類 category、金額 amount を、この順に取り出してください。',
      ...EXPENSES,
      answer: 'SELECT spent_on, category, amount FROM expenses;',
    },
    {
      id: 'song-quoted-aliases',
      kind: 'writeSql',
      title: '空白の入った列名',
      dialect: 'sqlite',
      statement:
        '曲の表 songs から、歌手 artist を「artist name」、曲名 title を「song title」という列名にして、この順に取り出してください。名前を " で囲むと、空白を含む名前も付けられます。',
      ...SONGS,
      answer: 'SELECT artist AS "artist name", title AS "song title" FROM songs;',
      columnNames: true,
    },
  ],
};
