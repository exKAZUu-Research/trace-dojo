import type { SqlLesson } from '../lesson';
import { EXPENSES, SONGS } from './tables';

export const lesson03: SqlLesson = {
  title: '条件を組み合わせる',
  topics: 'AND・OR・IN・BETWEEN・IS NULL・LIKE・GLOB',
  problems: [
    {
      id: 'in-and-below-1000',
      kind: 'chooseTable',
      title: 'IN と AND を組み合わせる',
      dialect: 'sqlite',
      statement: '家計簿の表 expenses に、次の SQL を実行します。',
      ...EXPENSES,
      answer: "SELECT item FROM expenses WHERE category IN ('食費', '日用品') AND amount < 1000;",
      mistakes: [
        "SELECT item FROM expenses WHERE category IN ('食費', '日用品') OR amount < 1000;",
        "SELECT item FROM expenses WHERE category NOT IN ('食費', '日用品') AND amount < 1000;",
        "SELECT item FROM expenses WHERE category IN ('食費', '日用品');",
      ],
    },
    {
      id: 'like-ignores-case',
      kind: 'chooseTable',
      title: 'LIKE と大文字・小文字',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。% は 0 文字以上の任意の文字列を表します。SQLite の LIKE は、英字の大文字と小文字を区別しません。',
      ...SONGS,
      answer: "SELECT title FROM songs WHERE title LIKE 'b%';",
      mistakes: [
        "SELECT title FROM songs WHERE title GLOB 'b*';",
        "SELECT title FROM songs WHERE title GLOB 'B*';",
        "SELECT title FROM songs WHERE title LIKE '%b%';",
      ],
    },
    {
      id: 'between-seconds',
      kind: 'writeSql',
      title: '3 分から 4 分の曲',
      dialect: 'sqlite',
      statement:
        '曲の表 songs から、長さ seconds が 180 秒以上 240 秒以下の曲の曲名 title と長さ seconds を、BETWEEN を使って取り出してください。',
      ...SONGS,
      answer: 'SELECT title, seconds FROM songs WHERE seconds BETWEEN 180 AND 240;',
      requiredSyntax: [{ pattern: String.raw`\bBETWEEN\b`, label: 'BETWEEN' }],
    },
    {
      id: 'is-null-memo',
      kind: 'writeSql',
      title: 'メモのない支出',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、メモ memo が付いていない（memo が NULL の）支出の品名 item と金額 amount を取り出してください。',
      ...EXPENSES,
      answer: 'SELECT item, amount FROM expenses WHERE memo IS NULL;',
    },
    {
      id: 'glob-capital-b',
      kind: 'writeSql',
      title: '大文字の B で始まる曲',
      dialect: 'sqlite',
      statement:
        '曲の表 songs から、曲名 title が大文字の B で始まる曲の曲名 title と歌手 artist を、GLOB を使って取り出してください。GLOB は LIKE に似た SQLite の演算子で、英字の大文字と小文字を区別します。0 文字以上の任意の文字列は、% ではなく * で表します。',
      ...SONGS,
      answer: "SELECT title, artist FROM songs WHERE title GLOB 'B*';",
      requiredSyntax: [{ pattern: String.raw`\bGLOB\b`, label: 'GLOB' }],
    },
  ],
};
