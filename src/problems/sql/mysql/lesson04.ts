// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { EMPLOYEES, MOVIES } from './tables';

export const lesson04: SqlLesson = {
  title: '並べ替えと件数',
  topics: 'ORDER BY・ASC・DESC・NULL の順番・LIMIT・DISTINCT',
  problems: [
    {
      id: 'order-by-two-keys',
      kind: 'chooseTable',
      title: '2 つの列で並べ替える',
      dialect: 'mysql',
      statement: '映画の表 movies に、次の SQL を実行します。評価 score が同じ作品の順番に気を付けましょう。',
      ...MOVIES,
      answer: 'SELECT title, score, minutes FROM movies WHERE score IS NOT NULL ORDER BY score DESC, minutes;',
      mistakes: [
        'SELECT title, score, minutes FROM movies WHERE score IS NOT NULL ORDER BY score DESC, minutes DESC;',
        'SELECT title, score, minutes FROM movies WHERE score IS NOT NULL ORDER BY score, minutes;',
        'SELECT title, score, minutes FROM movies WHERE score IS NOT NULL ORDER BY minutes;',
      ],
    },
    {
      id: 'order-by-null-first',
      kind: 'chooseTable',
      title: 'NULL の順番',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、次の SQL を実行します。MySQL は、並べ替えるときに NULL をどの値よりも小さいものとして扱います。',
      ...MOVIES,
      answer: 'SELECT title, score FROM movies ORDER BY score, id;',
      mistakes: [
        'SELECT title, score FROM movies ORDER BY score IS NULL, score, id;',
        'SELECT title, score FROM movies ORDER BY score DESC, id;',
        'SELECT title, score FROM movies WHERE score IS NOT NULL ORDER BY score, id;',
      ],
    },
    {
      id: 'order-by-longest',
      kind: 'writeSql',
      title: '上映時間の長い順',
      dialect: 'mysql',
      statement:
        '映画の表 movies から、ジャンル genre、作品名 title、上映時間 minutes を、この列の順に、上映時間の長い順に取り出してください。',
      ...MOVIES,
      answer: 'SELECT genre, title, minutes FROM movies ORDER BY minutes DESC;',
    },
    {
      id: 'limit-second-to-fifth',
      kind: 'writeSql',
      title: '月給の 2 位から 5 位',
      dialect: 'mysql',
      statement:
        '社員の表 employees の社員を月給 salary の高い順に並べ、2 番目から 5 番目までの 4 人の名前 name と月給 salary を取り出してください。MySQL では、LIMIT 飛ばす行数, 取り出す行数 とも書けます。',
      ...EMPLOYEES,
      answer: 'SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 1, 4;',
    },
    {
      id: 'distinct-departments',
      kind: 'writeSql',
      title: '月給が 30 万円以上の社員がいる部署',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、月給 salary が 300000 円以上の社員がいる部署 department を、重複なしで取り出してください。',
      ...EMPLOYEES,
      answer: 'SELECT DISTINCT department FROM employees WHERE salary >= 300000;',
    },
  ],
};
