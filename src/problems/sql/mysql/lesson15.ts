import type { SqlLesson } from '../lesson';
import { EMPLOYEES, HOTEL, MOVIES } from './tables';

export const lesson15: SqlLesson = {
  title: 'ビューとトランザクション',
  topics: 'CREATE VIEW・START TRANSACTION・COMMIT・ROLLBACK',
  problems: [
    {
      id: 'two-transactions',
      kind: 'chooseTable',
      title: '確定した変更と取り消した変更',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、次の SQL を実行します。START TRANSACTION から始めた変更は、COMMIT で確定し、ROLLBACK で取り消されます。',
      ...MOVIES,
      answer: `START TRANSACTION;
UPDATE movies SET score = 0 WHERE score IS NULL;
COMMIT;
START TRANSACTION;
UPDATE movies SET score = score + 5;
ROLLBACK;
SELECT title, score FROM movies;`,
      mistakes: [
        `START TRANSACTION;
UPDATE movies SET score = 0 WHERE score IS NULL;
ROLLBACK;
START TRANSACTION;
UPDATE movies SET score = score + 5;
ROLLBACK;
SELECT title, score FROM movies;`,
        `START TRANSACTION;
UPDATE movies SET score = 0 WHERE score IS NULL;
COMMIT;
START TRANSACTION;
UPDATE movies SET score = score + 5;
COMMIT;
SELECT title, score FROM movies;`,
        `START TRANSACTION;
UPDATE movies SET score = 0 WHERE score IS NULL;
ROLLBACK;
START TRANSACTION;
UPDATE movies SET score = score + 5;
COMMIT;
SELECT title, score FROM movies;`,
      ],
    },
    {
      id: 'view-after-update',
      kind: 'chooseTable',
      title: 'ビューと元の表の変更',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、次の SQL を実行します。ビューは SELECT に名前を付けたもので、使うたびに元の表から行を取り出します。',
      ...MOVIES,
      answer: `CREATE VIEW long_movies AS SELECT title, minutes FROM movies WHERE minutes >= 120;
UPDATE movies SET minutes = minutes + 10;
SELECT * FROM long_movies;`,
      mistakes: [
        `CREATE VIEW long_movies AS SELECT title, minutes FROM movies WHERE minutes >= 120;
SELECT * FROM long_movies;`,
        `CREATE VIEW long_movies AS SELECT title, minutes FROM movies WHERE minutes >= 120;
UPDATE movies SET minutes = minutes - 10;
SELECT * FROM long_movies;`,
        `CREATE VIEW long_movies AS SELECT title, minutes FROM movies WHERE minutes >= 120;
UPDATE movies SET minutes = minutes + 10;
SELECT title, minutes FROM movies;`,
      ],
    },
    {
      id: 'view-stay-details',
      kind: 'writeSql',
      title: '宿泊をまとめて見るビュー',
      dialect: 'mysql',
      statement:
        '宿泊の表 stays に客の表 guests と部屋の表 rooms をつないで、客の名前を guest、部屋の名前を room、泊数を nights という列名にして取り出すビュー stay_details を作り、そのビューから泊数が 2 以上の行のすべての列を取り出してください。',
      ...HOTEL,
      answer: `CREATE VIEW stay_details AS
SELECT g.name AS guest, r.name AS room, s.nights
FROM stays s
JOIN guests g ON s.guest_id = g.id
JOIN rooms r ON s.room_id = r.id;
SELECT * FROM stay_details WHERE nights >= 2;`,
      columnNames: true,
      // A table made from the same SELECT keeps the old nights, and a view that takes only stays of 2 nights or more, which
      // the statement asks of the SELECT from the view, shows no rows.
      checks: ['UPDATE stays SET nights = 1;\nSELECT * FROM stay_details;'],
      requiredSyntax: [{ pattern: String.raw`\bFROM\s+STAY_DETAILS\b`, label: 'FROM stay_details' }],
    },
    {
      id: 'view-department-stats',
      kind: 'writeSql',
      title: '部署のまとめのビュー',
      dialect: 'mysql',
      statement:
        '社員の表 employees の部署 department ごとに、社員の数を members、月給 salary の最大値を top_salary という列名にして、department、members、top_salary の順に取り出すビュー department_stats を作り、そのビューから社員が 2 人以上の部署の行のすべての列を取り出してください。',
      ...EMPLOYEES,
      answer: `CREATE VIEW department_stats AS
SELECT department, COUNT(*) AS members, MAX(salary) AS top_salary FROM employees GROUP BY department;
SELECT * FROM department_stats WHERE members >= 2;`,
      columnNames: true,
      checks: ['UPDATE employees SET salary = salary + 100000;\nSELECT * FROM department_stats;'],
      requiredSyntax: [{ pattern: String.raw`\bFROM\s+DEPARTMENT_STATS\b`, label: 'FROM department_stats' }],
    },
    {
      id: 'transaction-move-salary',
      kind: 'writeSql',
      title: '2 つの変更をまとめて確定する',
      dialect: 'mysql',
      statement:
        '社員の表 employees で、id が 1 の社員の月給 salary を 5000 円下げ、id が 2 の社員の月給を 5000 円上げてください。START TRANSACTION でトランザクションを始め、2 つの UPDATE の後に COMMIT で確定します。',
      ...EMPLOYEES,
      answer: `START TRANSACTION;
UPDATE employees SET salary = salary - 5000 WHERE id = 1;
UPDATE employees SET salary = salary + 5000 WHERE id = 2;
COMMIT;`,
      checks: ['ROLLBACK;\nSELECT * FROM employees;'],
      requiredSyntax: [
        {
          // One transaction, so nothing between its ends may end it or start another.
          pattern: String.raw`\bSTART\s+TRANSACTION\b(?:(?:(?!\b(?:BEGIN|START|COMMIT|ROLLBACK)\b)[\s\S])*?\bUPDATE\b){2}(?:(?!\b(?:BEGIN|START|ROLLBACK)\b)[\s\S])*?\bCOMMIT\b`,
          label: 'START TRANSACTION、2 つの UPDATE、COMMIT の順',
        },
      ],
    },
  ],
};
