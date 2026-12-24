// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { ANIMALS, SHOPS } from './tables';

export const lesson13: SqlLesson = {
  title: 'データを変える',
  topics: 'INSERT・INSERT SELECT・UPDATE・DELETE・MERGE',
  problems: [
    {
      id: 'delete-born-before',
      kind: 'chooseTable',
      title: '日付の条件で消す',
      dialect: 'oracle',
      statement: '動物園の動物の表 animals に、次の SQL を実行します。',
      ...ANIMALS,
      answer: "DELETE FROM animals WHERE born_on < DATE '2010-01-01';",
      mistakes: [
        "DELETE FROM animals WHERE born_on >= DATE '2010-01-01';",
        'DELETE FROM animals;',
        'DELETE FROM animals WHERE sponsor IS NULL;',
      ],
    },
    {
      id: 'merge-shops',
      kind: 'chooseTable',
      title: 'あれば更新、なければ追加',
      dialect: 'oracle',
      statement:
        '東店の商品の表 east_shop と西店の商品の表 west_shop に、次の SQL を実行します。MERGE は、USING の表の行ごとに、ON の条件に合う行が INTO の表にあれば WHEN MATCHED の UPDATE を、なければ WHEN NOT MATCHED の INSERT をします。',
      ...SHOPS,
      answer: `MERGE INTO east_shop e
USING west_shop w ON (e.item = w.item)
WHEN MATCHED THEN UPDATE SET e.price = w.price
WHEN NOT MATCHED THEN INSERT (item, price) VALUES (w.item, w.price);`,
      mistakes: [
        `MERGE INTO east_shop e
USING west_shop w ON (e.item = w.item)
WHEN MATCHED THEN UPDATE SET e.price = w.price;`,
        `MERGE INTO east_shop e
USING west_shop w ON (e.item = w.item)
WHEN NOT MATCHED THEN INSERT (item, price) VALUES (w.item, w.price);`,
        `MERGE INTO west_shop w
USING east_shop e ON (e.item = w.item)
WHEN MATCHED THEN UPDATE SET w.price = e.price
WHEN NOT MATCHED THEN INSERT (item, price) VALUES (e.item, e.price);`,
      ],
    },
    {
      id: 'insert-animal',
      kind: 'writeSql',
      title: '新しい動物を迎える',
      dialect: 'oracle',
      statement:
        "動物園の動物の表 animals に、id が 21、名前 name が 'ココ'、種類 species が 'シカ'、体重 weight が 35.5、誕生日 born_on が 2026 年 6 月 1 日の動物を加えてください。スポンサー sponsor は NULL にします。日付は DATE '2026-06-01' のように書きます。",
      ...ANIMALS,
      answer: `INSERT INTO animals (id, name, species, weight, born_on)
VALUES (21, 'ココ', 'シカ', 35.5, DATE '2026-06-01');`,
    },
    {
      id: 'update-sponsors',
      kind: 'writeSql',
      title: '友の会がスポンサーになる',
      dialect: 'oracle',
      statement:
        "動物園の動物の表 animals で、スポンサー sponsor のいない（sponsor が NULL の）動物のスポンサーを、すべて '友の会' に変えてください。",
      ...ANIMALS,
      answer: "UPDATE animals SET sponsor = '友の会' WHERE sponsor IS NULL;",
    },
    {
      id: 'insert-select-items',
      kind: 'writeSql',
      title: '西店の商品を東店にも置く',
      dialect: 'oracle',
      statement:
        '東店の表 east_shop に、西店の表 west_shop にあって東店にはない商品を、西店と同じ商品名 item と価格 price で加えてください。東店にすでにある商品の価格は変えません。INSERT INTO 表 の後に、VALUES の代わりに SELECT を書くと、その結果の行を加えられます。',
      ...SHOPS,
      answer: `INSERT INTO east_shop
SELECT item, price FROM west_shop WHERE item NOT IN (SELECT item FROM east_shop);`,
    },
  ],
};
