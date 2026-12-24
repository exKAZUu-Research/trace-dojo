// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { EMPLOYEES, MOVIES } from './tables';

export const lesson06: SqlLesson = {
  title: '集計する',
  topics: 'COUNT・COUNT(DISTINCT)・SUM・MAX・MIN',
  problems: [
    {
      id: 'count-rows-and-scores',
      kind: 'chooseTable',
      title: '行の数と値の数',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、次の SQL を実行します。COUNT(*) は行を数えますが、COUNT に列を渡すと、その列が NULL の行は数えません。',
      ...MOVIES,
      answer: 'SELECT COUNT(*), COUNT(score) FROM movies;',
      mistakes: [
        'SELECT COUNT(score), COUNT(*) FROM movies;',
        'SELECT COUNT(*), COUNT(minutes) FROM movies;',
        'SELECT COUNT(*), SUM(score) FROM movies;',
      ],
    },
    {
      id: 'first-and-last-hired',
      kind: 'chooseTable',
      title: '日付の最小と最大',
      dialect: 'mysql',
      statement: '社員の表 employees に、次の SQL を実行します。日付は、早いほど小さい値として扱われます。',
      ...EMPLOYEES,
      answer: 'SELECT MIN(hired_on), MAX(hired_on) FROM employees;',
      mistakes: [
        'SELECT MAX(hired_on), MIN(hired_on) FROM employees;',
        "SELECT MIN(hired_on), MAX(hired_on) FROM employees WHERE department = '開発';",
        'SELECT MIN(salary), MAX(salary) FROM employees;',
      ],
    },
    {
      id: 'sum-development-salary',
      kind: 'writeSql',
      title: '開発部の月給の合計',
      dialect: 'mysql',
      statement: "社員の表 employees で、部署 department が '開発' の社員の、月給 salary の合計を求めてください。",
      ...EMPLOYEES,
      answer: "SELECT SUM(salary) FROM employees WHERE department = '開発';",
    },
    {
      id: 'count-distinct-genres',
      kind: 'writeSql',
      title: 'ジャンルの種類の数',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、ジャンル genre が何種類あるかを求めてください。同じジャンルは 1 回だけ数えます。COUNT(DISTINCT 列) で、重複を除いた値の数を求められます。',
      ...MOVIES,
      answer: 'SELECT COUNT(DISTINCT genre) FROM movies;',
    },
    {
      id: 'difference-of-minutes',
      kind: 'writeSql',
      title: '一番長い映画と短い映画の差',
      dialect: 'mysql',
      statement:
        '映画の表 movies で、最も長い上映時間 minutes と最も短い上映時間の差（最大値から最小値を引いた数）を、1 つの列で求めてください。',
      ...MOVIES,
      answer: 'SELECT MAX(minutes) - MIN(minutes) FROM movies;',
    },
  ],
};
