// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { EMPLOYEES, MOVIES } from './tables';

export const lesson01: SqlLesson = {
  title: '表から列を取り出す',
  topics: 'SELECT・FROM・*・列の別名・バッククォート',
  problems: [
    {
      id: 'employee-departments',
      kind: 'chooseTable',
      title: '名前と部署',
      dialect: 'mysql',
      statement: '社員の表 employees に、次の SQL を実行します。',
      ...EMPLOYEES,
      answer: 'SELECT name, department FROM employees;',
      mistakes: [
        'SELECT * FROM employees;',
        'SELECT department, name FROM employees;',
        'SELECT name, salary FROM employees;',
      ],
    },
    {
      id: 'movie-aliases',
      kind: 'chooseTable',
      title: '列の名前を日本語にする',
      dialect: 'mysql',
      statement: '映画の表 movies に、列に別の名前を付ける次の SQL を実行します。',
      ...MOVIES,
      answer: 'SELECT title AS 作品名, minutes AS 上映時間 FROM movies;',
      columnNames: true,
      mistakes: [
        'SELECT title, minutes FROM movies;',
        'SELECT minutes AS 作品名, title AS 上映時間 FROM movies;',
        'SELECT title AS 作品名 FROM movies;',
      ],
    },
    {
      id: 'movie-all-columns',
      kind: 'writeSql',
      title: '映画の表のすべて',
      dialect: 'mysql',
      statement: '映画の表 movies から、すべての列を取り出してください。',
      ...MOVIES,
      answer: 'SELECT * FROM movies;',
    },
    {
      id: 'employee-hired-columns',
      kind: 'writeSql',
      title: '部署・名前・入社日',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、部署 department、名前 name、入社日 hired_on を、この順に取り出してください。',
      ...EMPLOYEES,
      answer: 'SELECT department, name, hired_on FROM employees;',
    },
    {
      id: 'movie-quoted-aliases',
      kind: 'writeSql',
      title: '空白を含む列名',
      dialect: 'mysql',
      statement:
        '映画の表 movies から、作品名 title を「movie title」、ジャンル genre を「movie genre」という列名にして、この順に取り出してください。MySQL では、空白を含む名前を ` （バッククォート）で囲みます。',
      ...MOVIES,
      answer: 'SELECT title AS `movie title`, genre AS `movie genre` FROM movies;',
      columnNames: true,
    },
  ],
};
