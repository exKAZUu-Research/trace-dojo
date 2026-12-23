import type { SqlLesson } from '../lesson';
import { EXPENSES, RENTALS, SONGS } from './tables';

export const lesson13: SqlLesson = {
  title: 'データを変える',
  topics: 'INSERT・UPDATE・DELETE・INSERT OR IGNORE・ON CONFLICT',
  problems: [
    {
      id: 'update-rating-null',
      kind: 'chooseTable',
      title: '評価を 1 上げる',
      dialect: 'sqlite',
      statement:
        '曲の表 songs に、次の SQL を実行します。評価 rating が NULL の行が条件に合うかどうかに気を付けましょう。',
      ...SONGS,
      answer: 'UPDATE songs SET rating = rating + 1 WHERE rating < 5;',
      mistakes: [
        'UPDATE songs SET rating = rating + 1;',
        'UPDATE songs SET rating = 1 WHERE rating < 5;',
        'UPDATE songs SET rating = IFNULL(rating, 0) + 1 WHERE rating < 5 OR rating IS NULL;',
      ],
    },
    {
      id: 'insert-or-ignore',
      kind: 'chooseTable',
      title: '同じ番号の行があれば加えない',
      dialect: 'sqlite',
      statement:
        '貸し自転車の利用者の表 riders、自転車の表 bikes、貸出の表 rentals がある所で、次の SQL を実行します。INSERT OR IGNORE は、同じ主キーの行がすでにある行だけを、加えずに飛ばします。',
      ...RENTALS,
      answer: "INSERT OR IGNORE INTO riders VALUES (2, '水野', '川沿い'), (9, '金田', '川沿い');",
      mistakes: [
        "INSERT OR REPLACE INTO riders VALUES (2, '水野', '川沿い'), (9, '金田', '川沿い');",
        "INSERT INTO riders VALUES (8, '水野', '川沿い'), (9, '金田', '川沿い');",
        "UPDATE riders SET name = '水野', area = '川沿い' WHERE id = 2;",
      ],
    },
    {
      id: 'upsert-bike',
      kind: 'writeSql',
      title: '自転車を加えるか、料金を変える',
      dialect: 'sqlite',
      statement:
        "自転車の表 bikes に、id が 5、名前 name が 'こまどり'、種類 kind が '電動'、1 時間の料金 hourly_fee が 550 の自転車を加えてください。ただし、id が 5 の自転車がすでにあるときは、行を加えずに、その自転車の 1 時間の料金だけを 550 に変えます。INSERT の最後に ON CONFLICT (列) DO UPDATE SET 列 = 値 を付けると、1 つの文でできます。",
      ...RENTALS,
      answer: `INSERT INTO bikes VALUES (5, 'こまどり', '電動', 550)
ON CONFLICT (id) DO UPDATE SET hourly_fee = 550;`,
    },
    {
      id: 'update-empty-memo',
      kind: 'writeSql',
      title: '空のメモを埋める',
      dialect: 'sqlite',
      statement: "家計簿の表 expenses で、メモ memo が NULL の支出のメモを、すべて 'メモなし' に変えてください。",
      ...EXPENSES,
      answer: "UPDATE expenses SET memo = 'メモなし' WHERE memo IS NULL;",
    },
    {
      id: 'delete-before-may',
      kind: 'writeSql',
      title: '古い支出を消す',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、使った日 spent_on が 2026 年 5 月 1 日より前の支出をすべて消してください。5 月 1 日の支出は残します。',
      ...EXPENSES,
      answer: "DELETE FROM expenses WHERE spent_on < '2026-05-01';",
    },
  ],
};
