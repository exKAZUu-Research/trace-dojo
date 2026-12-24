// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { EMPLOYEES, MOVIES } from './tables';

export const lesson07: SqlLesson = {
  title: 'グループごとに集計する',
  topics: 'GROUP BY・HAVING・GROUP_CONCAT',
  problems: [
    {
      id: 'group-by-average-minutes',
      kind: 'chooseTable',
      title: 'ジャンルごとの平均',
      dialect: 'mysql',
      statement: '映画の表 movies に、次の SQL を実行します。',
      ...MOVIES,
      answer: 'SELECT genre, AVG(minutes) FROM movies GROUP BY genre;',
      mistakes: [
        'SELECT genre, SUM(minutes) FROM movies GROUP BY genre;',
        'SELECT genre, MAX(minutes) FROM movies GROUP BY genre;',
        'SELECT genre, COUNT(*) FROM movies GROUP BY genre;',
      ],
    },
    {
      id: 'group-concat-names',
      kind: 'chooseTable',
      title: 'グループの名前をつなげる',
      dialect: 'mysql',
      statement:
        '社員の表 employees に、次の SQL を実行します。GROUP_CONCAT は、グループの値を , で区切ってつなげる MySQL の集約関数です。',
      ...EMPLOYEES,
      answer: 'SELECT department, GROUP_CONCAT(name ORDER BY id) AS members FROM employees GROUP BY department;',
      mistakes: [
        'SELECT department, GROUP_CONCAT(name ORDER BY id DESC) AS members FROM employees GROUP BY department;',
        'SELECT department, COUNT(name) AS members FROM employees GROUP BY department;',
        'SELECT department, MIN(name) AS members FROM employees GROUP BY department;',
      ],
    },
    {
      id: 'group-by-first-hired',
      kind: 'writeSql',
      title: '部署ごとの最初の入社日',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、部署 department ごとに、部署と、最も早い入社日 hired_on を取り出してください。',
      ...EMPLOYEES,
      answer: 'SELECT department, MIN(hired_on) FROM employees GROUP BY department;',
    },
    {
      id: 'having-average-minutes',
      kind: 'writeSql',
      title: '平均が 110 分以上のジャンル',
      dialect: 'mysql',
      statement:
        '映画の表 movies から、上映時間 minutes の平均が 110 分以上のジャンル genre について、ジャンルと上映時間の平均を取り出してください。',
      ...MOVIES,
      answer: 'SELECT genre, AVG(minutes) FROM movies GROUP BY genre HAVING AVG(minutes) >= 110;',
    },
    {
      id: 'group-by-scored-movies',
      kind: 'writeSql',
      title: '評価の付いた作品を数える',
      dialect: 'mysql',
      statement:
        '映画の表 movies で、評価 score が付いている（score が NULL でない）作品の数を、ジャンル genre ごとに数え、ジャンルと数を取り出してください。評価の付いた作品がないジャンルは含めません。',
      ...MOVIES,
      answer: 'SELECT genre, COUNT(*) FROM movies WHERE score IS NOT NULL GROUP BY genre;',
    },
  ],
};
