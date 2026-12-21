import { generation } from '../generation';

export const problems = {
  readArray: {
    title: '配列の要素と長さを使おう',
    program: `int[] values = { 2, 5, 1 };
int x = values[1];
int y = values.Length;
Turtle 亀 = new Turtle(x, y);`,
  },
  editArray: {
    title: '配列の要素を変更しよう',
    program: `int[] values = { 1, 2 };
values[0] = 4;
Turtle 亀 = new Turtle(values[0], values[1]);`,
  },
  resizeList: {
    title: 'リストに要素を追加して削除しよう',
    program: `List<int> values = new List<int> { 2, 4 };
values.Add(3);
values.RemoveAt(0);
Turtle 亀 = new Turtle(values[1], values.Count);`,
  },
  visitElements: {
    title: '配列を順番に処理しよう',
    program: `int[] turns = { 0, 1, 0 };
Turtle 亀 = new Turtle();
foreach (int turn in turns)
{
    if (turn == 1)
    {
        亀.右を向く();
    }
    亀.前に進む();
}`,
  },
  findValue: {
    title: '配列から値を探そう',
    program: `int[] values = { 4, 1, 3, 2 };
int target = 3;
int position = 0;
for (int i = 0; i < values.Length; i++)
{
    if (values[i] == target)
    {
        position = i;
        break;
    }
}
Turtle 亀 = new Turtle(position, target);`,
  },
  sumValues: {
    title: '配列の合計と条件を満たす件数を求めよう',
    program: `int[] values = { 2, 1, 3 };
int total = 0;
int count = 0;
foreach (int value in values)
{
    total += value;
    if (value >= 2)
    {
        count++;
    }
}
Turtle 亀 = new Turtle(total, count);`,
  },
  readGrid: {
    title: '矩形配列を行と列でたどろう',
    program: `int[,] grid = { { 1, 0 }, { 0, 1 } };
grid[1, 0] = 2;
int total = 0;
for (int row = 0; row < grid.GetLength(0); row++)
{
    for (int column = 0; column < grid.GetLength(1); column++)
    {
        total += grid[row, column];
    }
}
Turtle 亀 = new Turtle(total, 2);`,
  },
  readRows: {
    title: '長さが異なる行を持つジャグ配列をたどろう',
    program: `int[][] rows = { new int[] { 1 }, new int[] { 2, 1 } };
int total = 0;
foreach (int[] row in rows)
{
    foreach (int value in row)
    {
        total += value;
    }
}
Turtle 亀 = new Turtle(total, rows[1][0]);`,
  },
  readElement: {
    generation: generation('array'),
    title: '配列の添字を使おう',
    program: `int[] values = { 1, 3, 5 };
int y = values[2];
Turtle 亀 = new Turtle(2, y);`,
  },
  appendValue: {
    generation: generation('call'),
    title: 'リストの変化を追おう',
    program: `List<int> values = new List<int> { 4, 1 };
values.Add(3);
Turtle 亀 = new Turtle(values[2], values.Count);`,
  },
  visitAll: {
    generation: generation('member'),
    title: '配列の要素数を使おう',
    program: `int[] values = { 4, 1, 3 };
int last = values.Length - 1;
Turtle 亀 = new Turtle(values[last], last);`,
  },
  findMatch: {
    generation: generation('comparisonOperator'),
    title: '条件を満たす最初の要素を探そう',
    program: `int[] values = { 1, 3, 4 };
int x = 0;
foreach (int value in values)
{
    if (value >= 3)
    {
        x = value;
        break;
    }
}
Turtle 亀 = new Turtle(x, 2);`,
  },
  sumElements: {
    generation: generation('assignmentOperator'),
    title: '配列を順に集計しよう',
    program: `int[] values = { 1, 2, 1 };
int total = 0;
foreach (int value in values)
{
    total += value;
}
Turtle 亀 = new Turtle(total, 3);`,
  },
  pickElement: {
    generation: generation('array'),
    title: '配列の値を選ぼう',
    program: `int[] values = { 3, 1, 4 };
int x = values[1];
Turtle 亀 = new Turtle(x, 2);`,
  },
  setElement: {
    generation: generation('array'),
    title: '要素の更新結果を使おう',
    program: `int[] values = { 1, 3 };
values[0] = 2;
int total = 0;
foreach (int value in values)
{
    total += value;
}
Turtle 亀 = new Turtle(total, 1);`,
  },
  searchArray: {
    generation: generation('comparisonOperator'),
    title: '配列を探索しよう',
    program: `int[] values = { 1, 4, 2 };
int y = 0;
foreach (int value in values)
{
    if (value == 4)
    {
        y = value;
        break;
    }
}
Turtle 亀 = new Turtle(1, y);`,
  },
  combineElements: {
    generation: generation('comparisonOperator'),
    title: '条件に合う値を集計しよう',
    program: `int[] values = { 1, 2, 3 };
int total = 0;
foreach (int value in values)
{
    if (value <= 2)
    {
        total += value;
    }
}
Turtle 亀 = new Turtle(2, total);`,
  },
  pickCell: {
    generation: generation('array'),
    title: 'ジャグ配列の要素を選ぼう',
    program: `int[][] rows = { new int[] { 2 }, new int[] { 3, 5 } };
int y = rows[1][0];
Turtle 亀 = new Turtle(2, y);`,
  },
  pickCoordinates: {
    generation: generation('array'),
    title: '配列から座標を取り出そう',
    program: `int[] values = { 1, 5, 3 };
Turtle 亀 = new Turtle(values[2], values[0]);`,
  },
  useCount: {
    generation: generation('member', 'array'),
    title: 'リストの要素数を使おう',
    program: `List<int> values = new List<int> { 2, 4 };
Turtle 亀 = new Turtle(values.Count, values[0]);`,
  },
  replaceValue: {
    generation: generation('array'),
    title: '変更した要素を使おう',
    program: `int[] steps = { 1, 2, 3 };
steps[1] = 4;
Turtle 亀 = new Turtle(steps[1], 2);`,
  },
  removeFirst: {
    generation: generation('call', 'array'),
    title: 'リストで追加と削除を組み合わせよう',
    program: `List<int> values = new List<int> { 1, 3 };
values.Add(5);
values.RemoveAt(0);
Turtle 亀 = new Turtle(values[0], values[1]);`,
  },
  findLimit: {
    generation: generation('comparisonOperator'),
    title: '条件に合う要素の件数を求めよう',
    program: `int[] values = { 3, 1, 2 };
int count = 0;
foreach (int value in values)
{
    if (value >= 2)
    {
        count++;
    }
}
Turtle 亀 = new Turtle(count, values.Length);`,
  },
  sumSelected: {
    generation: generation('assignmentOperator'),
    title: '残りの歩数を求めよう',
    program: `int[] steps = { 1, 2 };
int remaining = 3;
foreach (int step in steps)
{
    remaining -= step;
}
Turtle 亀 = new Turtle(2, remaining);`,
  },
  tableValues: {
    generation: generation('arithmeticOperator'),
    title: '矩形配列の値を組み合わせよう',
    program: `int[,] grid = { { 3, 2 }, { 4, 1 } };
int x = grid[0, 0] + grid[1, 1];
int y = grid[1, 0] - grid[0, 1];
Turtle 亀 = new Turtle(x, y);`,
  },
  pairedArrays: {
    generation: generation('array'),
    title: '二つの配列を連動させよう',
    program: `int[] widths = { 1, 2 };
int[] heights = { 4, 3 };
widths[0] = heights[1];
heights[1] = widths[1];
Turtle 亀 = new Turtle(widths[0], heights[1]);`,
  },
  jaggedTotal: {
    generation: generation('comparisonOperator'),
    title: '行ごとに長さを比べて集計しよう',
    program: `int[][] rows = { new int[] { 1 }, new int[] { 2, 3 } };
int total = 0;
foreach (int[] row in rows)
{
    if (row.Length >= 2)
    {
        foreach (int value in row)
        {
            total += value;
        }
    }
}
Turtle 亀 = new Turtle(total, 2);`,
  },
  sumUntil: {
    generation: generation('comparisonOperator'),
    title: '条件を満たすまで集計しよう',
    program: `int[] values = { 1, 2, 3 };
int total = 0;
foreach (int value in values)
{
    total += value;
    if (total >= 3)
    {
        break;
    }
}
Turtle 亀 = new Turtle(total, values.Length);`,
  },
} as const;
