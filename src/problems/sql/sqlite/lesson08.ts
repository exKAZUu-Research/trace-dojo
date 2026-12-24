import type { SqlLesson } from '../lesson';
import { RENTALS, RENTALS_WITH_LOOKALIKES } from './tables';

const STATEMENT = '貸し自転車の利用者の表 riders、自転車の表 bikes、貸出の表 rentals に、次の SQL を実行します。';

export const lesson08: SqlLesson = {
  title: '表をつなぐ',
  topics: 'INNER JOIN・ON・表の別名・つないだ表の並べ替えと集計',
  problems: [
    {
      id: 'join-rentals-and-riders',
      kind: 'chooseTable',
      title: '貸出と利用者をつなぐ',
      dialect: 'sqlite',
      statement: `${STATEMENT}rentals t のように、表に短い別名を付けています。`,
      ...RENTALS,
      answer: 'SELECT r.name, t.hours FROM rentals t JOIN riders r ON t.rider_id = r.id;',
      mistakes: [
        'SELECT r.name, t.hours FROM rentals t JOIN riders r ON t.id = r.id;',
        'SELECT r.name, t.hours FROM rentals t JOIN riders r ON t.bike_id = r.id;',
        'SELECT r.name, t.hours FROM rentals t, riders r;',
      ],
    },
    {
      id: 'join-electric-bikes',
      kind: 'chooseTable',
      title: '電動自転車の貸出',
      dialect: 'sqlite',
      statement: STATEMENT,
      ...RENTALS,
      answer: "SELECT b.name, t.hours FROM rentals t JOIN bikes b ON t.bike_id = b.id WHERE b.kind = '電動';",
      mistakes: [
        "SELECT b.name, t.hours FROM rentals t JOIN bikes b ON t.bike_id = b.id WHERE b.kind <> '電動';",
        'SELECT b.name, t.hours FROM rentals t JOIN bikes b ON t.bike_id = b.id;',
        "SELECT b.name, t.hours FROM rentals t JOIN bikes b ON t.rider_id = b.id WHERE b.kind = '電動';",
      ],
    },
    {
      id: 'join-long-rentals',
      kind: 'writeSql',
      title: '長く借りた順',
      dialect: 'sqlite',
      statement:
        '貸出の表 rentals と利用者の表 riders をつないで、3 時間以上の貸出について、利用者の名前 name と時間 hours を、時間の長い順に取り出してください。rentals の rider_id が riders の id を指しています。',
      ...RENTALS_WITH_LOOKALIKES,
      answer: `SELECT r.name, t.hours FROM rentals t JOIN riders r ON t.rider_id = r.id
WHERE t.hours >= 3 ORDER BY t.hours DESC;`,
    },
    {
      id: 'join-hours-by-kind',
      kind: 'writeSql',
      title: '自転車の種類ごとの時間',
      dialect: 'sqlite',
      statement:
        '貸出の表 rentals と自転車の表 bikes をつないで、貸し出されたことのある自転車の種類 kind ごとに、種類と、貸出の時間 hours の合計を取り出してください。rentals の bike_id が bikes の id を指しています。',
      ...RENTALS_WITH_LOOKALIKES,
      answer: 'SELECT b.kind, SUM(t.hours) FROM rentals t JOIN bikes b ON t.bike_id = b.id GROUP BY b.kind;',
    },
    {
      id: 'join-expensive-rentals',
      kind: 'writeSql',
      title: '料金が 1000 円以上の貸出',
      dialect: 'sqlite',
      statement:
        '貸出の表 rentals と自転車の表 bikes をつないで、料金が 1000 円以上の貸出について、貸出の番号 id、自転車の名前 name、料金を、この順に取り出してください。料金は、自転車の 1 時間の料金 hourly_fee に時間 hours を掛けた数で、列の名前は fee にします。',
      ...RENTALS_WITH_LOOKALIKES,
      answer: `SELECT t.id, b.name, b.hourly_fee * t.hours AS fee
FROM rentals t JOIN bikes b ON t.bike_id = b.id
WHERE b.hourly_fee * t.hours >= 1000;`,
      columnNames: true,
    },
  ],
};
