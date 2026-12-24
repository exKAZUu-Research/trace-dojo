// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { EMPLOYEES, MOVIES } from './tables';

export const lesson02: SqlLesson = {
  title: '条件で行を絞る',
  topics: 'WHERE・比較演算子（=・<>・<・<=・>・>=）・日付の比較',
  problems: [
    {
      id: 'where-salary-below',
      kind: 'chooseTable',
      title: '月給で絞る',
      dialect: 'mysql',
      statement: '社員の表 employees に、次の SQL を実行します。',
      ...EMPLOYEES,
      answer: 'SELECT name, salary FROM employees WHERE salary < 300000;',
      mistakes: [
        'SELECT name, salary FROM employees WHERE salary <= 300000;',
        'SELECT name, salary FROM employees WHERE salary > 300000;',
        'SELECT name, salary FROM employees WHERE salary >= 300000;',
      ],
    },
    {
      id: 'where-not-development',
      kind: 'chooseTable',
      title: '開発部以外',
      dialect: 'mysql',
      statement: '社員の表 employees に、次の SQL を実行します。',
      ...EMPLOYEES,
      answer: "SELECT name, department FROM employees WHERE department <> '開発';",
      mistakes: [
        "SELECT name, department FROM employees WHERE department = '開発';",
        "SELECT name, department FROM employees WHERE department = '営業';",
        'SELECT name, department FROM employees;',
      ],
    },
    {
      id: 'where-within-two-hours',
      kind: 'writeSql',
      title: '2 時間以内の映画',
      dialect: 'mysql',
      statement:
        '映画の表 movies から、上映時間 minutes が 120 分以下の作品の、作品名 title と上映時間 minutes を取り出してください。',
      ...MOVIES,
      answer: 'SELECT title, minutes FROM movies WHERE minutes <= 120;',
    },
    {
      id: 'where-hired-since',
      kind: 'writeSql',
      title: '2020 年以降に入社した社員',
      dialect: 'mysql',
      statement:
        "社員の表 employees から、入社日 hired_on が 2020 年 1 月 1 日か、それより後の社員の名前 name と入社日 hired_on を取り出してください。日付は '2020-01-01' のように書いて、数と同じように比べます。",
      ...EMPLOYEES,
      answer: "SELECT name, hired_on FROM employees WHERE hired_on >= '2020-01-01';",
    },
    {
      id: 'where-not-animation',
      kind: 'writeSql',
      title: 'アニメ以外の映画',
      dialect: 'mysql',
      statement:
        "映画の表 movies から、ジャンル genre が 'アニメ' ではない作品の、すべての列を取り出してください。文字列は ' で囲みます。",
      ...MOVIES,
      answer: "SELECT * FROM movies WHERE genre <> 'アニメ';",
    },
  ],
};
