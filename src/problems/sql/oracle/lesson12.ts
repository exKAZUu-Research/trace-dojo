import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES, RENTALS } from './tables';

export const lesson12: SqlLesson = {
  title: '場合分けと名前付きの問い合わせ',
  topics: 'DECODE・CASE・WITH',
  problems: [
    {
      id: 'decode-species',
      kind: 'chooseTable',
      title: 'DECODE で分ける',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals に、次の SQL を実行します。DECODE は、1 つ目の引数を、後に続く「値, 結果」の組と順に比べ、等しい値の結果を返す Oracle の関数です。どれとも等しくなければ、組の後に 1 つだけ書いた引数を返し、それもなければ NULL を返します。',
      ...ANIMALS,
      answer: `SELECT name, DECODE(species, 'ゾウ', '東の広場', 'キリン', '西の広場', '小屋') AS place
FROM animals;`,
      mistakes: [
        `SELECT name, DECODE(species, 'ゾウ', '西の広場', 'キリン', '東の広場', '小屋') AS place
FROM animals;`,
        `SELECT name, DECODE(species, 'ゾウ', '東の広場', 'キリン', '西の広場') AS place
FROM animals;`,
        `SELECT name, DECODE(species, 'ゾウ', '東の広場', '小屋') AS place
FROM animals;`,
      ],
    },
    {
      id: 'with-light-dishes',
      kind: 'chooseTable',
      title: '軽い料理の問い合わせに名前を付ける',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes に、次の SQL を実行します。WITH は、問い合わせに名前を付けて、後の SELECT で表のように使えるようにします。',
      ...DISHES,
      answer: `WITH light_dishes AS (SELECT * FROM dishes WHERE calories <= 700)
SELECT kind, COUNT(*) FROM light_dishes GROUP BY kind;`,
      mistakes: [
        `WITH light_dishes AS (SELECT * FROM dishes WHERE calories < 700)
SELECT kind, COUNT(*) FROM light_dishes GROUP BY kind;`,
        `WITH light_dishes AS (SELECT * FROM dishes WHERE calories <= 700)
SELECT kind, COUNT(*) FROM dishes GROUP BY kind;`,
        `WITH light_dishes AS (SELECT * FROM dishes WHERE calories <= 700)
SELECT kind, MAX(calories) FROM light_dishes GROUP BY kind;`,
      ],
    },
    {
      id: 'case-weight-class',
      kind: 'writeSql',
      title: '体の大きさを言葉にする',
      dialect: 'oracle',
      statement:
        "動物園の動物の表 animals から、名前 name と体の大きさの区分を取り出してください。区分は、体重 weight が 1000 kg 以上なら '大型'、1000 kg 未満で 100 kg 以上なら '中型'、それ以外なら '小型' とします。区分の列の名前は weight_class にします。",
      ...ANIMALS,
      answer: `SELECT name,
  CASE WHEN weight >= 1000 THEN '大型' WHEN weight >= 100 THEN '中型' ELSE '小型' END AS weight_class
FROM animals;`,
      columnNames: true,
    },
    {
      id: 'case-count-two-columns',
      kind: 'writeSql',
      title: '高い料理と安い料理の数を並べる',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、種類 kind ごとに、種類、価格 price が 900 円以上の料理の数、900 円未満の料理の数を、この順に取り出してください。当てはまる料理がなければ、数は 0 にします。数の列の名前は、順に high_count、low_count にします。CASE で条件に合う行だけを 1 にすると、その合計で数えられます。',
      ...DISHES,
      answer: `SELECT kind,
  SUM(CASE WHEN price >= 900 THEN 1 ELSE 0 END) AS high_count,
  SUM(CASE WHEN price < 900 THEN 1 ELSE 0 END) AS low_count
FROM dishes GROUP BY kind;`,
      columnNames: true,
    },
    {
      id: 'with-bike-usage',
      kind: 'writeSql',
      title: '2 回以上借りられた自転車',
      dialect: 'oracle',
      statement:
        '貸し出しの表 rentals の自転車 bike_id ごとに、貸し出しの回数と、借りた時間 hours の合計を求める問い合わせに WITH で名前を付け、それを自転車の表 bikes とつないで、2 回以上借りられた自転車の、名前 name、回数、時間の合計を、この順に取り出してください。回数の列の名前は times、時間の合計の列の名前は total_hours にします。',
      ...RENTALS,
      answer: `WITH bike_usage AS (
  SELECT bike_id, COUNT(*) AS times, SUM(hours) AS total_hours FROM rentals GROUP BY bike_id
)
SELECT b.name, u.times, u.total_hours
FROM bike_usage u JOIN bikes b ON u.bike_id = b.id
WHERE u.times >= 2;`,
      columnNames: true,
      requiredSyntax: [{ pattern: String.raw`\bWITH\b`, label: 'WITH で名前を付けた問い合わせ' }],
    },
  ],
};
