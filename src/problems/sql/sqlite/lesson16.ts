import type { SqlLesson } from '../lesson';
import { EXPENSES } from './tables';

export const lesson16: SqlLesson = {
  title: 'ウィンドウ関数',
  topics: 'COUNT・SUM・LAG・ROW_NUMBER・OVER・PARTITION BY・ROWS',
  problems: [
    {
      id: 'window-count-by-category',
      kind: 'chooseTable',
      title: '同じ分類の支出の数',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses に、次の SQL を実行します。ウィンドウ関数は、行をまとめずに、ほかの行も見た値を各行に付けます。',
      ...EXPENSES,
      answer: 'SELECT item, category, COUNT(*) OVER (PARTITION BY category) AS items FROM expenses;',
      mistakes: [
        'SELECT item, category, COUNT(*) OVER () AS items FROM expenses;',
        'SELECT item, category, ROW_NUMBER() OVER (PARTITION BY category ORDER BY id) AS items FROM expenses;',
        'SELECT item, category, COUNT(*) OVER (ORDER BY id) AS items FROM expenses;',
      ],
    },
    {
      id: 'window-moving-sum',
      kind: 'chooseTable',
      title: '1 つ前の行との合計',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses に、次の SQL を実行します。ROWS BETWEEN 1 PRECEDING AND CURRENT ROW は、計算に使う行を、1 つ前の行と今の行だけにします。',
      ...EXPENSES,
      answer: `SELECT spent_on, amount,
  SUM(amount) OVER (ORDER BY spent_on ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) AS total
FROM expenses;`,
      mistakes: [
        `SELECT spent_on, amount,
  SUM(amount) OVER (ORDER BY spent_on) AS total
FROM expenses;`,
        `SELECT spent_on, amount,
  SUM(amount) OVER (ORDER BY spent_on ROWS BETWEEN CURRENT ROW AND 1 FOLLOWING) AS total
FROM expenses;`,
        `SELECT spent_on, amount,
  SUM(amount) OVER (ORDER BY spent_on ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) AS total
FROM expenses;`,
      ],
    },
    {
      id: 'window-expense-total',
      kind: 'writeSql',
      title: 'その日までの支出の合計',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、使った日 spent_on、品名 item、金額 amount と、最も早い日からその日までの金額の合計を、この列の順に取り出してください。SUM の OVER に ORDER BY を書くと、先頭の行からその行までの合計になり、ORDER BY の列の値が同じ行どうしは、まとめて足されます。合計の列の名前は total にします。',
      schema: EXPENSES.schema,
      datasets: [
        ...EXPENSES.datasets,
        // Two expenses of one day, whose totals both include the other.
        `INSERT INTO expenses VALUES
  (1, '卵', '食費', 260, '2026-04-10', NULL),
  (2, '電池', '日用品', 450, '2026-04-22', NULL),
  (3, '豆腐', '食費', 120, '2026-04-22', NULL),
  (4, '絵の具', '趣味', 980, '2026-05-09', NULL);`,
      ],
      answer: 'SELECT spent_on, item, amount, SUM(amount) OVER (ORDER BY spent_on) AS total FROM expenses;',
      columnNames: true,
    },
    {
      id: 'window-difference',
      kind: 'writeSql',
      title: '1 つ前の支出との差',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、使った日 spent_on、金額 amount と、その金額から 1 つ前に使った支出の金額を引いた差を、この列の順に取り出してください。最も早い支出では、差は NULL になります。LAG(列) OVER (ORDER BY 列) で、並べた順で 1 つ前の行の値を取り出せます。差の列の名前は difference にします。',
      ...EXPENSES,
      answer: 'SELECT spent_on, amount, amount - LAG(amount) OVER (ORDER BY spent_on) AS difference FROM expenses;',
      columnNames: true,
    },
    {
      id: 'window-latest-two',
      kind: 'writeSql',
      title: '分類ごとの新しい支出を 2 つまで',
      dialect: 'sqlite',
      statement:
        '家計簿の表 expenses から、同じ分類 category の中で使った日 spent_on の新しい順に 2 つまでの支出の、分類 category、品名 item、使った日 spent_on を、この順に取り出してください。分類の中での番号を ROW_NUMBER() を使って付ける問い合わせを FROM の副問い合わせか WITH に書き、番号が 2 以下の行を選びます。',
      ...EXPENSES,
      answer: `SELECT category, item, spent_on
FROM (
  SELECT category, item, spent_on, ROW_NUMBER() OVER (PARTITION BY category ORDER BY spent_on DESC) AS newest
  FROM expenses
) AS numbered
WHERE newest <= 2;`,
      requiredSyntax: [{ pattern: String.raw`\bROW_NUMBER\s*\(`, label: 'ROW_NUMBER()' }],
    },
  ],
};
