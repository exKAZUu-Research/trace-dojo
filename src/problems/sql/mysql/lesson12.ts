import type { SqlLesson } from '../lesson';
import { EMPLOYEES, MOVIES } from './tables';

export const lesson12: SqlLesson = {
  title: '場合分けと名前付きの問い合わせ',
  topics: 'IF・CASE・WITH',
  problems: [
    {
      id: 'if-salary-class',
      kind: 'chooseTable',
      title: 'IF で分ける',
      dialect: 'mysql',
      statement:
        '社員の表 employees に、次の SQL を実行します。IF は、1 つ目の条件が成り立てば 2 つ目の値を、成り立たなければ 3 つ目の値を返す MySQL の関数です。',
      ...EMPLOYEES,
      answer: "SELECT name, IF(salary >= 330000, 'A', 'B') AS salary_class FROM employees;",
      mistakes: [
        "SELECT name, IF(salary > 330000, 'A', 'B') AS salary_class FROM employees;",
        "SELECT name, IF(salary >= 330000, 'B', 'A') AS salary_class FROM employees;",
        "SELECT name, IF(salary >= 330000, 'A', NULL) AS salary_class FROM employees;",
      ],
    },
    {
      id: 'with-long-movies',
      kind: 'chooseTable',
      title: '長い映画の問い合わせに名前を付ける',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、次の SQL を実行します。WITH は、問い合わせに名前を付けて、後の SELECT で表のように使えるようにします。',
      ...MOVIES,
      answer: `WITH long_movies AS (SELECT * FROM movies WHERE minutes >= 120)
SELECT MAX(minutes), COUNT(*) FROM long_movies;`,
      mistakes: [
        `WITH long_movies AS (SELECT * FROM movies WHERE minutes > 120)
SELECT MAX(minutes), COUNT(*) FROM long_movies;`,
        `WITH long_movies AS (SELECT * FROM movies WHERE minutes >= 120)
SELECT MAX(minutes), COUNT(*) FROM movies;`,
        `WITH long_movies AS (SELECT * FROM movies WHERE minutes >= 120)
SELECT MIN(minutes), COUNT(*) FROM long_movies;`,
      ],
    },
    {
      id: 'case-score-level',
      kind: 'writeSql',
      title: '評価を言葉にする',
      dialect: 'mysql',
      statement:
        "映画の表 movies から、作品名 title と評価の段階を取り出してください。評価の段階は、評価 score が NULL なら '未評価'、80 以上なら '高評価'、それ以外なら '普通' とします。評価の段階の列の名前は level にします。",
      ...MOVIES,
      answer: `SELECT title,
  CASE WHEN score IS NULL THEN '未評価' WHEN score >= 80 THEN '高評価' ELSE '普通' END AS level
FROM movies;`,
      columnNames: true,
    },
    {
      id: 'count-high-salary',
      kind: 'writeSql',
      title: '部署ごとの月給 30 万円以上の人数',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、部署 department ごとに、部署と、月給 salary が 300000 円以上の社員の数を取り出してください。そのような社員がいない部署の数は 0 にします。社員の数の列の名前は high_count にします。IF や CASE で条件に合う行だけを 1 にすると、その合計で数えられます。',
      ...EMPLOYEES,
      answer: 'SELECT department, SUM(IF(salary >= 300000, 1, 0)) AS high_count FROM employees GROUP BY department;',
      columnNames: true,
    },
    {
      id: 'with-department-average',
      kind: 'writeSql',
      title: '部署の平均より高い月給',
      dialect: 'mysql',
      statement:
        '社員の表 employees から部署 department ごとの月給 salary の平均を求める問い合わせに WITH で名前を付け、それを employees とつないで、自分の部署の平均より月給が高い社員の名前 name、部署 department、月給 salary を、この順に取り出してください。',
      ...EMPLOYEES,
      answer: `WITH averages AS (SELECT department, AVG(salary) AS average FROM employees GROUP BY department)
SELECT e.name, e.department, e.salary
FROM employees e JOIN averages a ON e.department = a.department
WHERE e.salary > a.average;`,
      requiredSyntax: [{ pattern: String.raw`\bWITH\b`, label: 'WITH で名前を付けた問い合わせ' }],
    },
  ],
};
