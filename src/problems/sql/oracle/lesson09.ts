import type { SqlLesson } from '../lesson';
import { RENTALS, SHOPS } from './tables';

const STATEMENT = '貸し自転車の利用者の表 riders、自転車の表 bikes、貸し出しの表 rentals に、次の SQL を実行します。';

export const lesson09: SqlLesson = {
  title: '外部結合と 3 つの表',
  topics: 'LEFT JOIN・(+)・FULL JOIN・外部結合と集計・3 つの表の結合',
  problems: [
    {
      id: 'outer-join-plus',
      kind: 'chooseTable',
      title: '(+) の付いた結合',
      dialect: 'oracle',
      statement: `${STATEMENT}(+) は、Oracle の昔からの外部結合の書き方です。(+) を付けた側の表につながる行がなくても、もう一方の表の行は残り、足りない列は NULL になります。`,
      ...RENTALS,
      answer: 'SELECT b.name, t.hours FROM bikes b, rentals t WHERE t.bike_id(+) = b.id;',
      mistakes: [
        'SELECT b.name, t.hours FROM bikes b, rentals t WHERE t.bike_id = b.id;',
        'SELECT b.name, t.hours FROM bikes b, rentals t WHERE t.bike_id(+) = b.id AND t.id IS NULL;',
        'SELECT b.name, t.hours FROM bikes b, rentals t WHERE t.id(+) = b.id;',
      ],
    },
    {
      id: 'join-riders-and-bikes',
      kind: 'chooseTable',
      title: '利用者・貸し出し・自転車をつなぐ',
      dialect: 'oracle',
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
      id: 'left-join-total-hours',
      kind: 'writeSql',
      title: 'すべての利用者の合計時間',
      dialect: 'oracle',
      statement:
        '利用者の表 riders のすべての利用者について、利用者の名前 name と、その人が借りた時間 hours の合計を取り出してください。同じ名前の利用者がいても、id が違えば別の行にします。一度も借りていない利用者の合計は、NULL ではなく 0 にします。合計の列の名前は total_hours にします。',
      schema: RENTALS.schema,
      datasets: [
        ...RENTALS.datasets,
        // Two riders share a name, so that grouping by the name alone merges them.
        `INSERT INTO riders VALUES (1, '田中', '大津市'), (2, '田中', '京都市'), (3, '千葉', '草津市');
INSERT INTO bikes VALUES (1, 'こだま', 380), (2, 'のぞみ', 700);
INSERT INTO rentals VALUES (1, 1, 1, 2), (2, 3, 2, 3), (3, 1, 2, 4);`,
      ],
      answer: `SELECT r.name, NVL(SUM(t.hours), 0) AS total_hours
FROM riders r LEFT JOIN rentals t ON t.rider_id = r.id
GROUP BY r.id, r.name;`,
      columnNames: true,
    },
    {
      id: 'full-join-shops',
      kind: 'writeSql',
      title: '2 つの店の価格を並べる',
      dialect: 'oracle',
      statement:
        '東店の商品の表 east_shop と西店の商品の表 west_shop を商品名 item でつないで、どちらかの店にあるすべての商品について、商品名、東店の価格 price、西店の価格 price を、この順に取り出してください。片方の店にしかない商品は、もう一方の店の価格を NULL にします。FULL JOIN は、つながる行がない行を、両方の表から残します。列の名前は、順に item、east_price、west_price にします。',
      ...SHOPS,
      answer: `SELECT NVL(e.item, w.item) AS item, e.price AS east_price, w.price AS west_price
FROM east_shop e FULL JOIN west_shop w ON e.item = w.item;`,
      columnNames: true,
    },
    {
      id: 'join-expensive-bikes',
      kind: 'writeSql',
      title: '高い自転車に乗った人',
      dialect: 'oracle',
      statement:
        '貸し出しの表 rentals に利用者の表 riders と自転車の表 bikes をつないで、1 時間の料金 fee が 500 円以上の自転車の貸し出しについて、利用者の市 city、利用者の名前 name、自転車の名前 name を、この順に取り出してください。',
      ...RENTALS,
      answer: `SELECT r.city, r.name, b.name
FROM rentals t
JOIN riders r ON t.rider_id = r.id
JOIN bikes b ON t.bike_id = b.id
WHERE b.fee >= 500;`,
    },
  ],
};
