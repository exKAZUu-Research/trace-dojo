import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES, RENTALS } from './tables';

export const lesson15: SqlLesson = {
  title: 'ビューとトランザクション',
  topics: 'CREATE VIEW・COMMIT・ROLLBACK・自動で確定する文',
  problems: [
    {
      id: 'commit-then-rollback',
      kind: 'chooseTable',
      title: 'BEGIN のないトランザクション',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes に、次の SQL を実行します。Oracle では、BEGIN と書かなくても、最初の変更からトランザクションが始まります。変更は COMMIT で確定し、ROLLBACK で、最後に確定した後の変更が取り消されます。',
      ...DISHES,
      answer: `UPDATE dishes SET price = price + 100 WHERE kind = '和食';
COMMIT;
DELETE FROM dishes WHERE price < 800;
ROLLBACK;
SELECT name, price FROM dishes;`,
      mistakes: [
        `UPDATE dishes SET price = price + 100 WHERE kind = '和食';
COMMIT;
DELETE FROM dishes WHERE price < 800;
COMMIT;
SELECT name, price FROM dishes;`,
        `UPDATE dishes SET price = price + 100 WHERE kind = '和食';
DELETE FROM dishes WHERE price < 800;
ROLLBACK;
SELECT name, price FROM dishes;`,
        `UPDATE dishes SET price = price + 100 WHERE kind = '和食';
ROLLBACK;
DELETE FROM dishes WHERE price < 800;
COMMIT;
SELECT name, price FROM dishes;`,
      ],
    },
    {
      id: 'ddl-commits',
      kind: 'chooseTable',
      title: 'CREATE の前の変更',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes に、次の SQL を実行します。Oracle では、CREATE TABLE や CREATE VIEW のような文を実行すると、それまでの変更が自動で COMMIT されます。',
      ...DISHES,
      answer: `UPDATE dishes SET calories = 0 WHERE calories IS NULL;
CREATE VIEW light_dishes AS SELECT name, calories FROM dishes WHERE calories <= 620;
ROLLBACK;
SELECT * FROM light_dishes;`,
      mistakes: [
        `CREATE VIEW light_dishes AS SELECT name, calories FROM dishes WHERE calories <= 620;
UPDATE dishes SET calories = 0 WHERE calories IS NULL;
ROLLBACK;
SELECT * FROM light_dishes;`,
        `UPDATE dishes SET calories = 0 WHERE calories IS NULL;
CREATE VIEW light_dishes AS SELECT name, calories FROM dishes WHERE calories > 620;
ROLLBACK;
SELECT * FROM light_dishes;`,
        `UPDATE dishes SET calories = 0 WHERE calories IS NULL;
CREATE VIEW light_dishes AS SELECT name, calories FROM dishes;
ROLLBACK;
SELECT * FROM light_dishes;`,
      ],
    },
    {
      id: 'view-unsponsored',
      kind: 'writeSql',
      title: 'スポンサー募集中のビュー',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals から、スポンサー sponsor のいない（sponsor が NULL の）動物の名前 name、種類 species、体重 weight を、この順に取り出すビュー unsponsored を作り、そのビューから体重が 50 kg 未満の行のすべての列を取り出してください。',
      ...ANIMALS,
      answer: `CREATE VIEW unsponsored AS SELECT name, species, weight FROM animals WHERE sponsor IS NULL;
SELECT * FROM unsponsored WHERE weight < 50;`,
      // A table made from the same SELECT keeps the old rows, where a view shows the new ones. Some animals keep their
      // sponsors, so that a view of all animals differs too.
      checks: ['UPDATE animals SET sponsor = NULL WHERE weight >= 1000;\nSELECT * FROM unsponsored;'],
      requiredSyntax: [{ pattern: String.raw`\bFROM\s+UNSPONSORED\b`, label: 'FROM unsponsored' }],
    },
    {
      id: 'view-rental-charges',
      kind: 'writeSql',
      title: '料金を計算するビュー',
      dialect: 'oracle',
      statement:
        '貸し出しの表 rentals と自転車の表 bikes をつないで、貸し出しの番号 id、自転車の名前 name、料金（1 時間の料金 fee × 借りた時間 hours）を、列名 id、name、charge にして、この順に取り出すビュー rental_charges を作り、そのビューから料金が 1000 円以上の行のすべての列を取り出してください。',
      ...RENTALS,
      answer: `CREATE VIEW rental_charges AS
SELECT t.id, b.name, b.fee * t.hours AS charge
FROM rentals t JOIN bikes b ON t.bike_id = b.id;
SELECT * FROM rental_charges WHERE charge >= 1000;`,
      columnNames: true,
      // A view that takes only charges of 1000 or more, which the statement asks of the SELECT from the view, shows no rows.
      checks: ['UPDATE bikes SET fee = 1;\nSELECT * FROM rental_charges;'],
      requiredSyntax: [{ pattern: String.raw`\bFROM\s+RENTAL_CHARGES\b`, label: 'FROM rental_charges' }],
    },
    {
      id: 'transaction-delete-rider',
      kind: 'writeSql',
      title: '退会した利用者を消す',
      dialect: 'oracle',
      statement:
        '貸し自転車の利用者のうち、id が 1 の人が退会しました。貸し出しの表 rentals からこの人の貸し出し（rider_id が 1）をすべて消し、利用者の表 riders からこの人の行を消して、最後に COMMIT で確定してください。貸し出しが残っている利用者は、外部キーがあるので消せません。',
      ...RENTALS,
      answer: `DELETE FROM rentals WHERE rider_id = 1;
DELETE FROM riders WHERE id = 1;
COMMIT;`,
      checks: ['ROLLBACK;\nSELECT * FROM riders;', 'ROLLBACK;\nSELECT * FROM rentals;'],
      requiredSyntax: [{ pattern: String.raw`\bCOMMIT\b`, label: 'COMMIT' }],
    },
  ],
};
