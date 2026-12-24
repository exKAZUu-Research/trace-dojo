import type { SqlLesson } from '../lesson';
import { RENTALS, RENTALS_WITH_LOOKALIKES } from './tables';

const STATEMENT = '貸し自転車の利用者の表 riders、自転車の表 bikes、貸出の表 rentals に、次の SQL を実行します。';

export const lesson09: SqlLesson = {
  title: '外部結合と 3 つの表',
  topics: 'LEFT JOIN・外部結合と集計・3 つの表の結合',
  problems: [
    {
      id: 'left-join-riders',
      kind: 'chooseTable',
      title: 'すべての利用者と貸出',
      dialect: 'sqlite',
      statement: STATEMENT,
      ...RENTALS,
      answer: 'SELECT r.name, t.hours FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id;',
      mistakes: [
        'SELECT r.name, t.hours FROM riders r JOIN rentals t ON t.rider_id = r.id;',
        'SELECT r.name, t.hours FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id WHERE t.id IS NULL;',
        'SELECT r.name, t.hours FROM riders r LEFT JOIN rentals t ON t.id = r.id;',
      ],
    },
    {
      id: 'join-rental-details',
      kind: 'chooseTable',
      title: '利用者・貸出・自転車をつなぐ',
      dialect: 'sqlite',
      statement: STATEMENT,
      ...RENTALS,
      answer: `SELECT r.name AS rider, b.name AS bike
FROM rentals t
JOIN riders r ON t.rider_id = r.id
JOIN bikes b ON t.bike_id = b.id;`,
      mistakes: [
        `SELECT r.name AS rider, b.name AS bike
FROM rentals t
JOIN riders r ON t.rider_id = r.id
JOIN bikes b ON t.rider_id = b.id;`,
        `SELECT r.name AS rider, b.name AS bike
FROM rentals t
JOIN riders r ON t.bike_id = r.id
JOIN bikes b ON t.bike_id = b.id;`,
        'SELECT r.name AS rider, b.name AS bike FROM riders r JOIN bikes b ON r.id = b.id;',
      ],
    },
    {
      id: 'left-join-hours-by-rider',
      kind: 'writeSql',
      title: '利用者ごとの合計時間',
      dialect: 'sqlite',
      statement:
        '利用者の表 riders のすべての利用者について、利用者の名前 name と、その利用者の貸出の時間 hours の合計を取り出してください。同じ名前の利用者がいても、id が違えば別の行にします。一度も借りていない利用者の合計は 0 にします。IFNULL(値, 0) は、値が NULL なら 0 を、そうでなければその値を返します。',
      ...RENTALS_WITH_LOOKALIKES,
      answer: `SELECT r.name, IFNULL(SUM(t.hours), 0)
FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id
GROUP BY r.id, r.name;`,
    },
    {
      id: 'left-join-unused-bikes',
      kind: 'writeSql',
      title: '使われていない自転車',
      dialect: 'sqlite',
      statement:
        '自転車の表 bikes と貸出の表 rentals を LEFT JOIN でつないで、一度も貸し出されていない自転車の名前 name と種類 kind を取り出してください。',
      ...RENTALS_WITH_LOOKALIKES,
      answer: 'SELECT b.name, b.kind FROM bikes b LEFT JOIN rentals t ON t.bike_id = b.id WHERE t.id IS NULL;',
      requiredSyntax: [{ pattern: String.raw`\bLEFT\s+(?:OUTER\s+)?JOIN\b`, label: 'LEFT JOIN' }],
    },
    {
      id: 'join-electric-riders',
      kind: 'writeSql',
      title: '電動自転車を借りた人',
      dialect: 'sqlite',
      statement:
        "貸出の表 rentals に利用者の表 riders と自転車の表 bikes をつないで、種類 kind が '電動' の自転車の貸出について、利用者の名前 name、利用者の地区 area、自転車の名前 name、時間 hours を、この順に取り出してください。",
      ...RENTALS_WITH_LOOKALIKES,
      answer: `SELECT r.name, r.area, b.name, t.hours
FROM rentals t
JOIN riders r ON t.rider_id = r.id
JOIN bikes b ON t.bike_id = b.id
WHERE b.kind = '電動';`,
    },
  ],
};
