import type { SqlLesson } from '../lesson';
import { EMPLOYEES, HOTEL, MOVIES } from './tables';

export const lesson16: SqlLesson = {
  title: 'ウィンドウ関数',
  topics: 'RANK・DENSE_RANK・ROW_NUMBER・LAG・SUM・OVER・PARTITION BY',
  problems: [
    {
      id: 'window-dense-rank',
      kind: 'chooseTable',
      title: '同じ評価の順位',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、次の SQL を実行します。RANK は、同じ順位の行があると次の順位を飛ばしますが、DENSE_RANK は飛ばしません。',
      ...MOVIES,
      answer: `SELECT title, score, DENSE_RANK() OVER (ORDER BY score DESC) AS score_rank
FROM movies WHERE score IS NOT NULL;`,
      mistakes: [
        `SELECT title, score, RANK() OVER (ORDER BY score DESC) AS score_rank
FROM movies WHERE score IS NOT NULL;`,
        `SELECT title, score, ROW_NUMBER() OVER (ORDER BY score DESC, id) AS score_rank
FROM movies WHERE score IS NOT NULL;`,
        `SELECT title, score, DENSE_RANK() OVER (ORDER BY score) AS score_rank
FROM movies WHERE score IS NOT NULL;`,
      ],
    },
    {
      id: 'window-running-total',
      kind: 'chooseTable',
      title: '累計',
      dialect: 'mysql',
      statement:
        '旅館の客の表 guests、部屋の表 rooms、宿泊の表 stays に、次の SQL を実行します。OVER に、値が重ならない列の ORDER BY を書いた SUM は、先頭の行からその行までの合計になります。',
      ...HOTEL,
      answer: 'SELECT id, nights, SUM(nights) OVER (ORDER BY id) AS total FROM stays;',
      mistakes: [
        'SELECT id, nights, SUM(nights) OVER () AS total FROM stays;',
        'SELECT id, nights, SUM(nights) OVER (PARTITION BY guest_id ORDER BY id) AS total FROM stays;',
        'SELECT id, nights, SUM(nights) OVER (ORDER BY id DESC) AS total FROM stays;',
      ],
    },
    {
      id: 'window-hired-order',
      kind: 'writeSql',
      title: '部署の中での入社の順番',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、部署 department、名前 name、入社日 hired_on と、同じ部署の中で入社日の早い順に 1 から振った番号を、この列の順に取り出してください。番号は ROW_NUMBER() で振れます。番号の列の名前は hired_order にします。',
      ...EMPLOYEES,
      answer: `SELECT department, name, hired_on,
  ROW_NUMBER() OVER (PARTITION BY department ORDER BY hired_on) AS hired_order
FROM employees;`,
      columnNames: true,
    },
    {
      id: 'window-previous-employee',
      kind: 'writeSql',
      title: '1 つ前に入社した社員',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、名前 name、入社日 hired_on と、その社員の 1 つ前に入社した社員の名前を、この列の順に取り出してください。最初に入社した社員では、1 つ前の社員の名前は NULL になります。LAG(列) OVER (ORDER BY 列) で、並べた順で 1 つ前の行の値を取り出せます。1 つ前の社員の名前の列の名前は previous_name にします。',
      ...EMPLOYEES,
      answer: 'SELECT name, hired_on, LAG(name) OVER (ORDER BY hired_on) AS previous_name FROM employees;',
      columnNames: true,
    },
    {
      id: 'window-longest-by-genre',
      kind: 'writeSql',
      title: 'ジャンルごとの一番長い映画',
      dialect: 'mysql',
      statement:
        '映画の表 movies から、同じジャンル genre の中で上映時間 minutes が最も長い作品の、ジャンル genre、作品名 title、上映時間 minutes を、この順に取り出してください。ジャンルの中での順位を RANK() を使って付ける問い合わせを FROM の副問い合わせか WITH に書き、順位が 1 の行を選びます。',
      ...MOVIES,
      // 光の帯 ties with 時間の扉 as the longest of its genre, which a ranking that also orders by another column misses.
      datasets: [
        ...MOVIES.datasets.slice(0, 2),
        `${MOVIES.datasets[2]}
INSERT INTO movies VALUES (9, '光の帯', 'SF', 139, 70);`,
      ],
      answer: `SELECT genre, title, minutes
FROM (
  SELECT genre, title, minutes, RANK() OVER (PARTITION BY genre ORDER BY minutes DESC) AS minutes_rank
  FROM movies
) AS ranked
WHERE minutes_rank = 1;`,
      requiredSyntax: [{ pattern: String.raw`\bRANK\s*\(`, label: 'RANK()' }],
    },
  ],
};
