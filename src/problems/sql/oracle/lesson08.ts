import type { SqlLesson } from '../lesson';
import { RENTALS, RENTALS_WITH_LOOKALIKES } from './tables';

const STATEMENT = '貸し自転車の利用者の表 riders、自転車の表 bikes、貸し出しの表 rentals に、次の SQL を実行します。';

export const lesson08: SqlLesson = {
  title: '表をつなぐ',
  topics: 'INNER JOIN・ON・表の別名・FROM に , で並べる結合',
  problems: [
    {
      id: 'join-riders',
      kind: 'chooseTable',
      title: '貸し出しと利用者をつなぐ',
      dialect: 'oracle',
      statement: `${STATEMENT}rentals t のように、表に短い別名を付けています。Oracle では、表の別名の前に AS を書けません。`,
      ...RENTALS,
      answer: 'SELECT r.name, t.hours FROM rentals t JOIN riders r ON t.rider_id = r.id;',
      mistakes: [
        'SELECT r.name, t.hours FROM rentals t JOIN riders r ON t.id = r.id;',
        'SELECT r.name, t.hours FROM rentals t JOIN riders r ON t.bike_id = r.id;',
        'SELECT r.name, t.hours FROM rentals t CROSS JOIN riders r;',
      ],
    },
    {
      id: 'join-with-comma',
      kind: 'chooseTable',
      title: '昔からの結合の書き方',
      dialect: 'oracle',
      statement: `${STATEMENT}FROM に表を , で並べ、つなぐ条件を WHERE に書く、Oracle の昔からの書き方です。`,
      ...RENTALS,
      answer: `SELECT b.name, t.hours FROM rentals t, bikes b
WHERE t.bike_id = b.id AND t.hours >= 3;`,
      mistakes: [
        'SELECT b.name, t.hours FROM rentals t, bikes b WHERE t.bike_id = b.id;',
        'SELECT b.name, t.hours FROM rentals t, bikes b WHERE t.hours >= 3;',
        'SELECT b.name, t.hours FROM rentals t, bikes b WHERE t.rider_id = b.id AND t.hours >= 3;',
      ],
    },
    {
      id: 'join-rental-bikes',
      kind: 'writeSql',
      title: '借りられた自転車',
      dialect: 'oracle',
      statement:
        '貸し出しの表 rentals と自転車の表 bikes をつないで、貸し出しの番号 id、自転車の名前 name、借りた時間 hours を、この順に取り出してください。rentals の bike_id が bikes の id を指しています。',
      ...RENTALS,
      answer: 'SELECT t.id, b.name, t.hours FROM rentals t JOIN bikes b ON t.bike_id = b.id;',
    },
    {
      id: 'join-otsu-riders',
      kind: 'writeSql',
      title: '大津市の利用者の貸し出し',
      dialect: 'oracle',
      statement:
        "貸し出しの表 rentals と利用者の表 riders をつないで、市 city が '大津市' の利用者の貸し出しについて、利用者の名前 name と借りた時間 hours を取り出してください。rentals の rider_id が riders の id を指しています。",
      ...RENTALS,
      answer: "SELECT r.name, t.hours FROM rentals t JOIN riders r ON t.rider_id = r.id WHERE r.city = '大津市';",
    },
    {
      id: 'join-rental-charges',
      kind: 'writeSql',
      title: '料金の高い貸し出しから',
      dialect: 'oracle',
      statement:
        '貸し出しの表 rentals と自転車の表 bikes をつないで、自転車の名前 name と貸し出しの料金を、この列の順に、料金の高い順に取り出してください。料金は、自転車の 1 時間の料金 fee に借りた時間 hours を掛けた数で、列の名前は charge にします。',
      ...RENTALS_WITH_LOOKALIKES,
      answer: `SELECT b.name, b.fee * t.hours AS charge
FROM rentals t JOIN bikes b ON t.bike_id = b.id
ORDER BY charge DESC;`,
      columnNames: true,
    },
  ],
};
