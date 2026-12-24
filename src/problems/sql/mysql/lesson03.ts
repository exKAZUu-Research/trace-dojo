import type { SqlLesson } from '../lesson';
import { EMPLOYEES, MOVIES } from './tables';

export const lesson03: SqlLesson = {
  title: '条件を組み合わせる',
  topics: 'AND・OR・NOT・NOT IN・BETWEEN・LIKE・IS NOT NULL',
  problems: [
    {
      id: 'or-sales-or-high-salary',
      kind: 'chooseTable',
      title: 'OR で組み合わせる',
      dialect: 'mysql',
      statement: '社員の表 employees に、次の SQL を実行します。',
      ...EMPLOYEES,
      answer: "SELECT name FROM employees WHERE department = '営業' OR salary >= 330000;",
      mistakes: [
        "SELECT name FROM employees WHERE department = '営業' AND salary >= 330000;",
        "SELECT name FROM employees WHERE department = '営業';",
        "SELECT name FROM employees WHERE NOT department = '営業' AND salary >= 330000;",
      ],
    },
    {
      id: 'is-not-null-score',
      kind: 'chooseTable',
      title: 'NULL ではない行を探す',
      dialect: 'mysql',
      statement: '映画の表 movies に、次の SQL を実行します。評価 score が NULL の作品は、まだ評価が付いていません。',
      ...MOVIES,
      answer: 'SELECT title, score FROM movies WHERE score IS NOT NULL;',
      mistakes: [
        'SELECT title, score FROM movies WHERE score IS NULL;',
        'SELECT title, score FROM movies WHERE score <> NULL;',
        'SELECT title, score FROM movies;',
      ],
    },
    {
      id: 'not-in-departments',
      kind: 'writeSql',
      title: '営業でも総務でもない社員',
      dialect: 'mysql',
      statement:
        "社員の表 employees から、部署 department が '営業' でも '総務' でもない社員の名前 name と部署 department を、NOT IN を使って取り出してください。",
      ...EMPLOYEES,
      answer: "SELECT name, department FROM employees WHERE department NOT IN ('営業', '総務');",
      requiredSyntax: [{ pattern: String.raw`\bNOT\b(?:(?!\b(?:AND|OR)\b)[^;])*\bIN\s*\(`, label: 'NOT IN' }],
    },
    {
      id: 'between-hired-dates',
      kind: 'writeSql',
      title: '期間の中に入社した社員',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、入社日 hired_on が 2018 年 1 月 1 日から 2021 年 12 月 31 日まで（両方の日を含みます）の社員の名前 name と入社日 hired_on を、BETWEEN を使って取り出してください。',
      ...EMPLOYEES,
      answer: "SELECT name, hired_on FROM employees WHERE hired_on BETWEEN '2018-01-01' AND '2021-12-31';",
      requiredSyntax: [{ pattern: String.raw`\bBETWEEN\b`, label: 'BETWEEN' }],
    },
    {
      id: 'like-two-characters',
      kind: 'writeSql',
      title: '「◯田」さん',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、名前 name が 2 文字で、2 文字目が「田」の社員の名前 name と部署 department を、LIKE を使って取り出してください。_ は、ちょうど 1 文字の任意の文字を表します。',
      ...EMPLOYEES,
      answer: "SELECT name, department FROM employees WHERE name LIKE '_田';",
      requiredSyntax: [{ pattern: String.raw`\bLIKE\b`, label: 'LIKE' }],
    },
  ],
};
