// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { COURSES } from './tables';

const STATEMENT =
  '春の講座の受講者の表 spring_course と、夏の講座の受講者の表 summer_course に、次の SQL を実行します。';

export const lesson10: SqlLesson = {
  title: '結果を組み合わせる',
  topics: 'UNION・UNION ALL・INTERSECT・EXCEPT',
  problems: [
    {
      id: 'union-students',
      kind: 'chooseTable',
      title: '2 つの結果を合わせる',
      dialect: 'postgresql',
      statement: STATEMENT,
      ...COURSES,
      answer: 'SELECT student FROM spring_course UNION SELECT student FROM summer_course;',
      mistakes: [
        'SELECT student FROM spring_course UNION ALL SELECT student FROM summer_course;',
        'SELECT student FROM spring_course INTERSECT SELECT student FROM summer_course;',
        'SELECT student FROM spring_course EXCEPT SELECT student FROM summer_course;',
      ],
    },
    {
      id: 'except-summer-only',
      kind: 'chooseTable',
      title: '結果の差を取る',
      dialect: 'postgresql',
      statement: STATEMENT,
      ...COURSES,
      answer: 'SELECT student FROM summer_course EXCEPT SELECT student FROM spring_course;',
      mistakes: [
        'SELECT student FROM spring_course EXCEPT SELECT student FROM summer_course;',
        'SELECT student FROM summer_course INTERSECT SELECT student FROM spring_course;',
        'SELECT student FROM summer_course UNION SELECT student FROM spring_course;',
      ],
    },
    {
      id: 'union-either-course',
      kind: 'writeSql',
      title: 'どちらかの受講者',
      dialect: 'postgresql',
      statement:
        '春の講座の表 spring_course と夏の講座の表 summer_course の、どちらかを受講した人の名前 student を、重複なしで取り出してください。',
      ...COURSES,
      answer: 'SELECT student FROM spring_course UNION SELECT student FROM summer_course;',
    },
    {
      id: 'intersect-both',
      kind: 'writeSql',
      title: '両方の受講者',
      dialect: 'postgresql',
      statement:
        '春の講座の表 spring_course と夏の講座の表 summer_course の、両方を受講した人の名前 student を取り出してください。',
      ...COURSES,
      answer: 'SELECT student FROM spring_course INTERSECT SELECT student FROM summer_course;',
    },
    {
      id: 'except-spring-only',
      kind: 'writeSql',
      title: '春だけの受講者',
      dialect: 'postgresql',
      statement:
        '春の講座の表 spring_course の受講者のうち、夏の講座の表 summer_course を受講していない人の名前 student を取り出してください。',
      ...COURSES,
      answer: 'SELECT student FROM spring_course EXCEPT SELECT student FROM summer_course;',
    },
  ],
};
