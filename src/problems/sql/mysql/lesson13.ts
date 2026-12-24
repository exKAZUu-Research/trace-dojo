import type { SqlLesson } from '../lesson';
import { EMPLOYEES, HOTEL, MOVIES } from './tables';

export const lesson13: SqlLesson = {
  title: 'データを変える',
  topics: 'INSERT・UPDATE・DELETE・ON DUPLICATE KEY UPDATE',
  problems: [
    {
      id: 'update-long-service',
      kind: 'chooseTable',
      title: '長く働く社員の昇給',
      dialect: 'mysql',
      statement: '社員の表 employees に、次の SQL を実行します。',
      ...EMPLOYEES,
      answer: "UPDATE employees SET salary = salary + 10000 WHERE hired_on < '2018-01-01';",
      mistakes: [
        'UPDATE employees SET salary = salary + 10000;',
        "UPDATE employees SET salary = 10000 WHERE hired_on < '2018-01-01';",
        "UPDATE employees SET salary = salary + 10000 WHERE hired_on >= '2018-01-01';",
      ],
    },
    {
      id: 'insert-on-duplicate-key',
      kind: 'chooseTable',
      title: 'あれば更新、なければ追加',
      dialect: 'mysql',
      statement:
        '旅館の客の表 guests、部屋の表 rooms、宿泊の表 stays がある所で、次の SQL を実行します。ON DUPLICATE KEY UPDATE を付けた INSERT は、同じ主キーの行がすでにあると、行を加えずに、その行の UPDATE の後に書いた列だけを変えます。',
      ...HOTEL,
      answer: "INSERT INTO rooms VALUES (2, '新館', 9900) ON DUPLICATE KEY UPDATE fee = 9900;",
      mistakes: [
        "UPDATE rooms SET name = '新館', fee = 9900 WHERE id = 2;",
        "INSERT INTO rooms VALUES (12, '新館', 9900);",
        "INSERT INTO rooms VALUES (2, '新館', 9900) ON DUPLICATE KEY UPDATE fee = fee + 9900;",
      ],
    },
    {
      id: 'insert-two-employees',
      kind: 'writeSql',
      title: '2 人の社員を加える',
      dialect: 'mysql',
      statement:
        "社員の表 employees に、次の 2 人を加えてください。1 人目は、id が 11、名前 name が '相沢'、部署 department が '営業'、月給 salary が 250000、入社日 hired_on が 2026 年 4 月 1 日です。2 人目は、id が 12、名前が '今野'、部署が '人事'、月給が 255000、入社日が 2026 年 4 月 1 日です。2 人とも、電話番号 phone は NULL にします。",
      ...EMPLOYEES,
      answer: `INSERT INTO employees (id, name, department, salary, hired_on) VALUES
  (11, '相沢', '営業', 250000, '2026-04-01'),
  (12, '今野', '人事', 255000, '2026-04-01');`,
    },
    {
      id: 'update-two-columns',
      kind: 'writeSql',
      title: '部署の異動と昇給',
      dialect: 'mysql',
      statement:
        "社員の表 employees で、部署 department が '総務' の社員について、部署を '管理' に変え、月給 salary を 10000 円ずつ上げてください。1 つの UPDATE で、複数の列を , で区切って変えられます。",
      ...EMPLOYEES,
      answer: "UPDATE employees SET department = '管理', salary = salary + 10000 WHERE department = '総務';",
    },
    {
      id: 'delete-unscored',
      kind: 'writeSql',
      title: '評価のない作品を消す',
      dialect: 'mysql',
      statement: '映画の表 movies から、評価 score が付いていない（score が NULL の）作品をすべて消してください。',
      ...MOVIES,
      answer: 'DELETE FROM movies WHERE score IS NULL;',
    },
  ],
};
