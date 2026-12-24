import type { SqlLesson } from '../lesson';
import { HOTEL } from './tables';

const STATEMENT = '旅館の客の表 guests、部屋の表 rooms、宿泊の表 stays に、次の SQL を実行します。';

export const lesson08: SqlLesson = {
  title: '表をつなぐ',
  topics: 'INNER JOIN・ON・表の別名・つないだ表の計算と集計',
  problems: [
    {
      id: 'join-rooms',
      kind: 'chooseTable',
      title: '宿泊と部屋をつなぐ',
      dialect: 'mysql',
      statement: `${STATEMENT}stays s のように、表に短い別名を付けています。`,
      ...HOTEL,
      answer: 'SELECT r.name, s.nights FROM stays s JOIN rooms r ON s.room_id = r.id;',
      mistakes: [
        'SELECT r.name, s.nights FROM stays s JOIN rooms r ON s.id = r.id;',
        'SELECT r.name, s.nights FROM stays s JOIN rooms r ON s.guest_id = r.id;',
        'SELECT r.name, s.nights FROM stays s, rooms r;',
      ],
    },
    {
      id: 'join-guests-outside-tokyo',
      kind: 'chooseTable',
      title: '東京都以外の客の宿泊',
      dialect: 'mysql',
      statement: STATEMENT,
      ...HOTEL,
      answer: "SELECT g.name, s.nights FROM stays s JOIN guests g ON s.guest_id = g.id WHERE g.prefecture <> '東京都';",
      mistakes: [
        "SELECT g.name, s.nights FROM stays s JOIN guests g ON s.guest_id = g.id WHERE g.prefecture = '東京都';",
        'SELECT g.name, s.nights FROM stays s JOIN guests g ON s.guest_id = g.id;',
        "SELECT g.name, s.nights FROM stays s JOIN guests g ON s.room_id = g.id WHERE g.prefecture <> '東京都';",
      ],
    },
    {
      id: 'join-stay-charge',
      kind: 'writeSql',
      title: '宿泊の料金',
      dialect: 'mysql',
      statement:
        '宿泊の表 stays と部屋の表 rooms をつないで、宿泊の番号 id と、その宿泊の料金を、この順に取り出してください。料金は、部屋の 1 泊の料金 fee に泊数 nights を掛けた数で、列の名前は charge にします。stays の room_id が rooms の id を指しています。',
      ...HOTEL,
      answer: 'SELECT s.id, r.fee * s.nights AS charge FROM stays s JOIN rooms r ON s.room_id = r.id;',
      columnNames: true,
    },
    {
      id: 'join-expensive-rooms',
      kind: 'writeSql',
      title: '1 泊 1 万円以上の部屋の宿泊',
      dialect: 'mysql',
      statement:
        '宿泊の表 stays と部屋の表 rooms をつないで、1 泊の料金 fee が 10000 円以上の部屋の宿泊について、部屋の名前 name、1 泊の料金 fee、泊数 nights を、この順に取り出してください。',
      ...HOTEL,
      answer: 'SELECT r.name, r.fee, s.nights FROM stays s JOIN rooms r ON s.room_id = r.id WHERE r.fee >= 10000;',
    },
    {
      id: 'join-nights-by-guest',
      kind: 'writeSql',
      title: '客ごとの泊数の合計',
      dialect: 'mysql',
      statement:
        '宿泊の表 stays と客の表 guests をつないで、泊まったことのある客ごとに、客の名前 name と泊数 nights の合計を取り出してください。stays の guest_id が guests の id を指しています。',
      ...HOTEL,
      answer: 'SELECT g.name, SUM(s.nights) FROM stays s JOIN guests g ON s.guest_id = g.id GROUP BY g.id, g.name;',
    },
  ],
};
