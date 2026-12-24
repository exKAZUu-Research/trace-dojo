import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES, RENTALS } from './tables';

export const lesson16: SqlLesson = {
  title: 'ウィンドウ関数',
  topics: 'RANK・ROW_NUMBER・LAG・COUNT・SUM・OVER・PARTITION BY',
  problems: [
    {
      id: 'window-calorie-rank',
      kind: 'chooseTable',
      title: 'カロリーの順位',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes に、次の SQL を実行します。カロリー calories が同じ料理の順位と、その次の順位に気を付けましょう。',
      ...DISHES,
      answer: `SELECT name, calories, RANK() OVER (ORDER BY calories DESC) AS calorie_rank
FROM dishes WHERE calories IS NOT NULL;`,
      mistakes: [
        `SELECT name, calories, DENSE_RANK() OVER (ORDER BY calories DESC) AS calorie_rank
FROM dishes WHERE calories IS NOT NULL;`,
        `SELECT name, calories, ROW_NUMBER() OVER (ORDER BY calories DESC, id) AS calorie_rank
FROM dishes WHERE calories IS NOT NULL;`,
        `SELECT name, calories, RANK() OVER (ORDER BY calories) AS calorie_rank
FROM dishes WHERE calories IS NOT NULL;`,
      ],
    },
    {
      id: 'window-hours-by-bike',
      kind: 'chooseTable',
      title: '自転車ごとの累計',
      dialect: 'oracle',
      statement:
        '貸し自転車の利用者の表 riders、自転車の表 bikes、貸し出しの表 rentals に、次の SQL を実行します。OVER に PARTITION BY と ORDER BY を書いた SUM は、同じグループの先頭の行からその行までの合計になります。ORDER BY の列の値が同じ行どうしは、まとめて足されます。',
      ...RENTALS,
      answer: `SELECT id, bike_id, SUM(hours) OVER (PARTITION BY bike_id ORDER BY id) AS total_hours
FROM rentals;`,
      mistakes: [
        'SELECT id, bike_id, SUM(hours) OVER (ORDER BY id) AS total_hours FROM rentals;',
        'SELECT id, bike_id, SUM(hours) OVER (PARTITION BY bike_id) AS total_hours FROM rentals;',
        'SELECT id, bike_id, hours AS total_hours FROM rentals;',
      ],
    },
    {
      id: 'window-count-species',
      kind: 'writeSql',
      title: '同じ種類の仲間の数',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals から、名前 name、種類 species と、同じ種類の動物の数（自分も含みます）を、この順に取り出してください。GROUP BY と違い、行はまとめません。動物の数の列の名前は species_count にします。',
      ...ANIMALS,
      answer: 'SELECT name, species, COUNT(*) OVER (PARTITION BY species) AS species_count FROM animals;',
      columnNames: true,
    },
    {
      id: 'window-price-difference',
      kind: 'writeSql',
      title: '1 つ安い料理との差',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、名前 name、価格 price と、価格の安い順に並べたときの 1 つ前の料理との価格の差（その料理の価格から 1 つ前の料理の価格を引いた数）を、この順に取り出してください。最も安い料理の差は NULL になります。LAG(列) OVER (ORDER BY 列) で、並べた順で 1 つ前の行の値を取り出せます。差の列の名前は difference にします。',
      ...DISHES,
      answer: 'SELECT name, price, price - LAG(price) OVER (ORDER BY price) AS difference FROM dishes;',
      columnNames: true,
    },
    {
      id: 'window-top-two-of-kind',
      kind: 'writeSql',
      title: '種類ごとの高い料理を 2 つまで',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、同じ種類 kind の中で価格 price の高いほうから 2 つまでの料理の、種類 kind、名前 name、価格 price を、この順に取り出してください。種類の中での価格の順位を、ウィンドウ関数の ROW_NUMBER() か RANK() を使って付ける問い合わせを FROM の副問い合わせか WITH に書き、順位が 2 以下の行を選びます。',
      schema: DISHES.schema,
      datasets: [
        ...DISHES.datasets,
        // Two dishes share the highest price of 洋食, so that DENSE_RANK() also takes the third, unlike the other two.
        `INSERT INTO dishes VALUES
  (1, 'ハヤシライス', '洋食', 1200, 780),
  (2, 'ビーフシチュー', '洋食', 1200, 690),
  (3, 'グラタン', '洋食', 900, 640),
  (4, 'おでん', '和食', 600, 410);`,
      ],
      answer: `SELECT kind, name, price
FROM (
  SELECT kind, name, price, ROW_NUMBER() OVER (PARTITION BY kind ORDER BY price DESC) AS price_rank
  FROM dishes
)
WHERE price_rank <= 2;`,
      requiredSyntax: [
        { pattern: String.raw`\b(?:ROW_NUMBER|RANK)\s*\(\s*\)\s*OVER\b`, label: 'ROW_NUMBER() か RANK() の OVER' },
      ],
    },
  ],
};
