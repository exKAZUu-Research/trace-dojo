// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { HOTEL } from './tables';

const STATEMENT = '旅館の客の表 guests、部屋の表 rooms、宿泊の表 stays に、次の SQL を実行します。';

export const lesson09: SqlLesson = {
  title: '外部結合と 3 つの表',
  topics: 'LEFT JOIN・外部結合と集計・ON の条件・3 つの表の結合',
  problems: [
    {
      id: 'left-join-rooms',
      kind: 'chooseTable',
      title: 'すべての部屋と宿泊',
      dialect: 'mysql',
      statement: STATEMENT,
      ...HOTEL,
      answer: 'SELECT r.name, s.nights FROM rooms r LEFT JOIN stays s ON s.room_id = r.id;',
      mistakes: [
        'SELECT r.name, s.nights FROM rooms r JOIN stays s ON s.room_id = r.id;',
        'SELECT r.name, s.nights FROM rooms r LEFT JOIN stays s ON s.room_id = r.id WHERE s.id IS NULL;',
        'SELECT r.name, s.nights FROM rooms r LEFT JOIN stays s ON s.id = r.id;',
      ],
    },
    {
      id: 'join-guests-and-rooms',
      kind: 'chooseTable',
      title: '客・宿泊・部屋をつなぐ',
      dialect: 'mysql',
      statement: STATEMENT,
      ...HOTEL,
      answer: `SELECT g.name AS guest, r.name AS room
FROM stays s
JOIN guests g ON s.guest_id = g.id
JOIN rooms r ON s.room_id = r.id;`,
      mistakes: [
        `SELECT g.name AS guest, r.name AS room
FROM stays s
JOIN guests g ON s.guest_id = g.id
JOIN rooms r ON s.guest_id = r.id;`,
        `SELECT g.name AS guest, r.name AS room
FROM stays s
JOIN guests g ON s.guest_id = g.id
JOIN rooms r ON s.id = r.id;`,
        'SELECT g.name AS guest, r.name AS room FROM guests g JOIN rooms r ON g.id = r.id;',
      ],
    },
    {
      id: 'left-join-count-stays',
      kind: 'writeSql',
      title: '部屋ごとの宿泊の回数',
      dialect: 'mysql',
      statement:
        '部屋の表 rooms のすべての部屋について、部屋の名前 name と、その部屋の宿泊の回数を取り出してください。一度も使われていない部屋の回数は 0 にします。',
      ...HOTEL,
      answer: 'SELECT r.name, COUNT(s.id) FROM rooms r LEFT JOIN stays s ON s.room_id = r.id GROUP BY r.id, r.name;',
    },
    {
      id: 'left-join-long-stays',
      kind: 'writeSql',
      title: 'すべての客と 2 泊以上の宿泊',
      dialect: 'mysql',
      statement:
        '客の表 guests のすべての客について、客の名前 name と、その客の 2 泊以上の宿泊の泊数 nights を取り出してください。2 泊以上の宿泊がない客は、泊数を NULL にして 1 行で取り出します。LEFT JOIN の ON には、AND で条件を加えられます。',
      ...HOTEL,
      answer: 'SELECT g.name, s.nights FROM guests g LEFT JOIN stays s ON s.guest_id = g.id AND s.nights >= 2;',
    },
    {
      id: 'join-prefecture-and-room',
      kind: 'writeSql',
      title: 'どこから来てどこに泊まったか',
      dialect: 'mysql',
      statement:
        '宿泊の表 stays に客の表 guests と部屋の表 rooms をつないで、2 泊以上の宿泊について、客の都道府県 prefecture、部屋の名前 name、泊数 nights を、この順に取り出してください。',
      ...HOTEL,
      answer: `SELECT g.prefecture, r.name, s.nights
FROM stays s
JOIN guests g ON s.guest_id = g.id
JOIN rooms r ON s.room_id = r.id
WHERE s.nights >= 2;`,
    },
  ],
};
