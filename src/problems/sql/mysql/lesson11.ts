// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { EMPLOYEES, HOTEL } from './tables';

export const lesson11: SqlLesson = {
  title: '副問い合わせ',
  topics: 'WHERE や FROM の中の SELECT・NOT IN・NOT EXISTS',
  problems: [
    {
      id: 'subquery-below-average',
      kind: 'chooseTable',
      title: '平均より低い月給',
      dialect: 'mysql',
      statement: '社員の表 employees に、次の SQL を実行します。',
      ...EMPLOYEES,
      answer: 'SELECT name, salary FROM employees WHERE salary < (SELECT AVG(salary) FROM employees);',
      mistakes: [
        'SELECT name, salary FROM employees WHERE salary > (SELECT AVG(salary) FROM employees);',
        'SELECT name, salary FROM employees WHERE salary < (SELECT MAX(salary) FROM employees);',
        'SELECT name, salary FROM employees WHERE salary <= (SELECT MIN(salary) FROM employees);',
      ],
    },
    {
      id: 'subquery-unused-rooms',
      kind: 'chooseTable',
      title: 'NOT IN と副問い合わせ',
      dialect: 'mysql',
      statement: '旅館の客の表 guests、部屋の表 rooms、宿泊の表 stays に、次の SQL を実行します。',
      ...HOTEL,
      answer: 'SELECT name FROM rooms WHERE id NOT IN (SELECT room_id FROM stays);',
      mistakes: [
        'SELECT name FROM rooms WHERE id IN (SELECT room_id FROM stays);',
        'SELECT name FROM rooms WHERE id NOT IN (SELECT guest_id FROM stays);',
        'SELECT name FROM rooms;',
      ],
    },
    {
      id: 'subquery-same-department',
      kind: 'writeSql',
      title: '青木さんと同じ部署の社員',
      dialect: 'mysql',
      statement:
        "社員の表 employees から、名前 name が '青木' の社員と同じ部署 department の社員（青木さんも含みます）の名前 name と部署 department を取り出してください。青木さんの部署は、副問い合わせを使って求めます。",
      ...EMPLOYEES,
      answer: `SELECT name, department FROM employees
WHERE department = (SELECT department FROM employees WHERE name = '青木');`,
      requiredSyntax: [{ pattern: String.raw`\(\s*SELECT\b`, label: '青木さんの部署を求める副問い合わせ' }],
    },
    {
      id: 'subquery-not-exists',
      kind: 'writeSql',
      title: '泊まったことのない客',
      dialect: 'mysql',
      statement:
        '客の表 guests から、宿泊の表 stays に宿泊が 1 つもない客の名前 name と都道府県 prefecture を、NOT EXISTS を使って取り出してください。',
      ...HOTEL,
      answer: 'SELECT name, prefecture FROM guests g WHERE NOT EXISTS (SELECT * FROM stays s WHERE s.guest_id = g.id);',
      requiredSyntax: [{ pattern: String.raw`\bNOT\b[\s(]*EXISTS\s*\(`, label: 'NOT EXISTS' }],
    },
    {
      id: 'subquery-most-nights',
      kind: 'writeSql',
      title: '一番長く泊まった客の泊数',
      dialect: 'mysql',
      statement:
        '宿泊の表 stays の客 guest_id ごとの泊数 nights の合計を求める副問い合わせを FROM に書き、その合計の中で最も大きい数を取り出してください。合計の列に total のような別名を付けると、外側の SELECT で使えます。MySQL では、FROM に書いた副問い合わせに AS t のような別名が必要です。',
      ...HOTEL,
      answer: 'SELECT MAX(total) FROM (SELECT guest_id, SUM(nights) AS total FROM stays GROUP BY guest_id) AS t;',
      requiredSyntax: [{ pattern: String.raw`\bFROM\s*\([\s(]*(?:SELECT|WITH)\b`, label: 'FROM に書いた副問い合わせ' }],
    },
  ],
};
