import type { SqlLesson } from '../lesson';
import { CLUBS } from './tables';

const STATEMENT =
  'テニス部の表 tennis_club と音楽部の表 music_club に、次の SQL を実行します。両方の部に入っている人もいます。';

export const lesson10: SqlLesson = {
  title: '結果を組み合わせる',
  topics: 'UNION・UNION ALL・INTERSECT・EXCEPT',
  problems: [
    {
      id: 'union-all-clubs',
      kind: 'chooseTable',
      title: '2 つの部の名簿を縦に並べる',
      dialect: 'mysql',
      statement: STATEMENT,
      ...CLUBS,
      answer: 'SELECT name FROM tennis_club UNION ALL SELECT name FROM music_club;',
      mistakes: [
        'SELECT name FROM tennis_club UNION SELECT name FROM music_club;',
        'SELECT name FROM tennis_club INTERSECT SELECT name FROM music_club;',
        'SELECT name FROM tennis_club EXCEPT SELECT name FROM music_club;',
      ],
    },
    {
      id: 'intersect-clubs',
      kind: 'chooseTable',
      title: '両方の部にいる人',
      dialect: 'mysql',
      statement: STATEMENT,
      ...CLUBS,
      answer: 'SELECT name, grade FROM tennis_club INTERSECT SELECT name, grade FROM music_club;',
      mistakes: [
        'SELECT name, grade FROM tennis_club UNION SELECT name, grade FROM music_club;',
        'SELECT name, grade FROM tennis_club EXCEPT SELECT name, grade FROM music_club;',
        'SELECT name, grade FROM music_club EXCEPT SELECT name, grade FROM tennis_club;',
      ],
    },
    {
      id: 'union-all-with-club-name',
      kind: 'writeSql',
      title: '部の名前を付けた名簿',
      dialect: 'mysql',
      statement:
        "テニス部の表 tennis_club の全員と音楽部の表 music_club の全員を 1 つの名簿にして、名前 name と部の名前を、この順に取り出してください。部の名前は、tennis_club の人には 'テニス部'、music_club の人には '音楽部' と入れ、列の名前は club にします。両方の部に入っている人は 2 行になります。",
      ...CLUBS,
      answer: `SELECT name, 'テニス部' AS club FROM tennis_club
UNION ALL
SELECT name, '音楽部' FROM music_club;`,
      columnNames: true,
    },
    {
      id: 'except-music-only',
      kind: 'writeSql',
      title: '音楽部だけの人',
      dialect: 'mysql',
      statement:
        '音楽部の表 music_club に入っていて、テニス部の表 tennis_club には入っていない人の、名前 name と学年 grade を取り出してください。',
      ...CLUBS,
      answer: 'SELECT name, grade FROM music_club EXCEPT SELECT name, grade FROM tennis_club;',
    },
    {
      id: 'union-third-graders',
      kind: 'writeSql',
      title: 'どちらかの部の 3 年生',
      dialect: 'mysql',
      statement:
        'テニス部の表 tennis_club と音楽部の表 music_club の、どちらかに入っている 3 年生（学年 grade が 3）の名前 name を、重複なしで取り出してください。',
      ...CLUBS,
      answer: `SELECT name FROM tennis_club WHERE grade = 3
UNION
SELECT name FROM music_club WHERE grade = 3;`,
    },
  ],
};
