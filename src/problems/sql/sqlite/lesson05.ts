// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { EXPENSES, SONGS } from './tables';

export const lesson05: SqlLesson = {
  title: '計算と関数',
  topics: '整数の割り算・%・SUBSTR・||・DATE・ROUND',
  problems: [
    {
      id: 'integer-division',
      kind: 'chooseTable',
      title: '秒を分と秒に分ける',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。SQLite では、整数を整数で割ると、小数点以下を切り捨てた整数になります。% は割り算の余りを求めます。',
      ...SONGS,
      answer: 'SELECT title, seconds / 60 AS minutes, seconds % 60 AS rest FROM songs;',
      mistakes: [
        'SELECT title, ROUND(seconds / 60.0, 2) AS minutes, seconds % 60 AS rest FROM songs;',
        'SELECT title, seconds % 60 AS minutes, seconds / 60 AS rest FROM songs;',
        'SELECT title, seconds / 60 AS minutes, seconds - 60 AS rest FROM songs;',
      ],
    },
    {
      id: 'substr-month',
      kind: 'chooseTable',
      title: '日付から月を切り出す',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses に、次の SQL を実行します。SUBSTR(文字列, 位置, 文字数) は、文字列の中の、1 から数えた位置から始まる部分を取り出します。',
      ...EXPENSES,
      answer: 'SELECT item, SUBSTR(spent_on, 6, 2) AS month FROM expenses;',
      mistakes: [
        'SELECT item, SUBSTR(spent_on, 1, 4) AS month FROM expenses;',
        'SELECT item, SUBSTR(spent_on, 9, 2) AS month FROM expenses;',
        'SELECT item, SUBSTR(spent_on, 6) AS month FROM expenses;',
      ],
    },
    {
      id: 'concat-title-artist',
      kind: 'writeSql',
      title: '「Blue Sky / ハルカ」と書く',
      dialect: 'sqlite',
      statement:
        "曲の表 songs から、「Blue Sky / ハルカ」のように、曲名 title と歌手 artist を ' / '（前後に半角の空白が 1 つずつあるスラッシュ）でつないだ文字列を取り出してください。文字列は || でつなげます。つないだ列の名前は label にします。",
      ...SONGS,
      answer: "SELECT title || ' / ' || artist AS label FROM songs;",
      columnNames: true,
    },
    {
      id: 'date-week-later',
      kind: 'writeSql',
      title: '1 週間後の日付',
      dialect: 'sqlite',
      statement:
        "家計簿の表 expenses から、品名 item と、使った日 spent_on の 7 日後の日付を、この順に取り出してください。SQLite では、DATE(日付, '+1 days') のように書くと、日付を進められます。7 日後の日付の列の名前は week_later にします。",
      ...EXPENSES,
      answer: "SELECT item, DATE(spent_on, '+7 days') AS week_later FROM expenses;",
      columnNames: true,
    },
    {
      id: 'round-minutes',
      kind: 'writeSql',
      title: '長さを分で表す',
      dialect: 'sqlite',
      statement:
        '曲の表 songs から、曲名 title と、長さ seconds を 60 で割って分に直した数を、この順に取り出してください。分に直した数は、ROUND(数, 1) で小数第 1 位までに四捨五入し、列の名前は minutes にします。整数どうしの割り算では小数点以下がなくなるので、60.0 で割ります。',
      ...SONGS,
      answer: 'SELECT title, ROUND(seconds / 60.0, 1) AS minutes FROM songs;',
      columnNames: true,
    },
  ],
};
