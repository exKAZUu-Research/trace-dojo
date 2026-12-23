import type { SqlLesson } from '../lesson';
import { EXPENSES, RENTALS, SONGS } from './tables';

export const lesson15: SqlLesson = {
  title: 'ビューとトランザクション',
  topics: 'CREATE VIEW・BEGIN・COMMIT・ROLLBACK',
  problems: [
    {
      id: 'rollback-delete',
      kind: 'chooseTable',
      title: '取り消した削除',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。BEGIN から始めた変更は、COMMIT で確定し、ROLLBACK で取り消されます。',
      ...SONGS,
      answer: `BEGIN;
DELETE FROM songs WHERE rating IS NULL;
ROLLBACK;
SELECT COUNT(*) FROM songs;`,
      mistakes: [
        `BEGIN;
DELETE FROM songs WHERE rating IS NULL;
COMMIT;
SELECT COUNT(*) FROM songs;`,
        `BEGIN;
DELETE FROM songs WHERE rating IS NOT NULL;
COMMIT;
SELECT COUNT(*) FROM songs;`,
        `BEGIN;
DELETE FROM songs;
COMMIT;
SELECT COUNT(*) FROM songs;`,
      ],
    },
    {
      id: 'view-after-insert',
      kind: 'chooseTable',
      title: 'ビューを作った後に加えた行',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses に、次の SQL を実行します。ビューは SELECT に名前を付けたもので、使うたびに元の表から行を取り出します。',
      ...EXPENSES,
      answer: `CREATE VIEW daily_goods AS SELECT item, amount FROM expenses WHERE category = '日用品';
INSERT INTO expenses VALUES (21, 'ほうき', '日用品', 890, '2026-07-01', NULL), (22, '切手', '通信費', 110, '2026-07-02', NULL);
SELECT * FROM daily_goods;`,
      mistakes: [
        `CREATE VIEW daily_goods AS SELECT item, amount FROM expenses WHERE category = '日用品';
SELECT * FROM daily_goods;`,
        `CREATE VIEW daily_goods AS SELECT item, amount FROM expenses;
INSERT INTO expenses VALUES (21, 'ほうき', '日用品', 890, '2026-07-01', NULL), (22, '切手', '通信費', 110, '2026-07-02', NULL);
SELECT * FROM daily_goods;`,
        `CREATE VIEW daily_goods AS SELECT item, amount FROM expenses WHERE category IN ('日用品', '通信費');
INSERT INTO expenses VALUES (21, 'ほうき', '日用品', 890, '2026-07-01', NULL), (22, '切手', '通信費', 110, '2026-07-02', NULL);
SELECT * FROM daily_goods;`,
      ],
    },
    {
      id: 'view-favorite-songs',
      kind: 'writeSql',
      title: 'お気に入りの曲のビュー',
      dialect: 'sqlite',
      statement:
        '曲の表 songs から評価 rating が 4 以上の曲の曲名 title、歌手 artist、長さ seconds を、この順に取り出すビュー favorite_songs を作り、そのビューから長さが 240 秒より短い行のすべての列を取り出してください。',
      ...SONGS,
      answer: `CREATE VIEW favorite_songs AS SELECT title, artist, seconds FROM songs WHERE rating >= 4;
SELECT * FROM favorite_songs WHERE seconds < 240;`,
      // A table made from the same SELECT keeps the old ratings, where a view shows the new ones.
      checks: ['UPDATE songs SET rating = 5;\nSELECT * FROM favorite_songs;'],
    },
    {
      id: 'view-bike-usage',
      kind: 'writeSql',
      title: '自転車の利用状況のビュー',
      dialect: 'sqlite',
      statement:
        '貸出の表 rentals と自転車の表 bikes をつないで、貸し出されたことのある自転車ごとに、自転車の名前を name、貸出の回数を times、時間 hours の合計を total という列名にして、この順に取り出すビュー bike_usage を作り、そのビューから回数が 2 回以上の行のすべての列を取り出してください。',
      ...RENTALS,
      answer: `CREATE VIEW bike_usage AS
SELECT b.name, COUNT(*) AS times, SUM(t.hours) AS total
FROM rentals t JOIN bikes b ON t.bike_id = b.id
GROUP BY b.id, b.name;
SELECT * FROM bike_usage WHERE times >= 2;`,
      columnNames: true,
      checks: ['UPDATE rentals SET hours = hours + 10;\nSELECT * FROM bike_usage;'],
    },
    {
      id: 'transaction-tidy-expenses',
      kind: 'writeSql',
      title: '2 つの整理をまとめて確定する',
      dialect: 'sqlite',
      statement:
        "家計簿の表 expenses で、分類 category が '日用品' の支出の分類を '生活費' に変え、金額 amount が 500 円より少ない支出を消してください。BEGIN でトランザクションを始め、UPDATE と DELETE の後に COMMIT で確定します。",
      ...EXPENSES,
      answer: `BEGIN;
UPDATE expenses SET category = '生活費' WHERE category = '日用品';
DELETE FROM expenses WHERE amount < 500;
COMMIT;`,
      requiredSyntax: [
        { pattern: String.raw`\bBEGIN\b`, label: 'BEGIN' },
        { pattern: String.raw`\bCOMMIT\b`, label: 'COMMIT' },
      ],
    },
  ],
};
