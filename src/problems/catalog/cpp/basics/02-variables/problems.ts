import { edits } from '../edits';
import { program } from '../program';

export const problems = {
  keepValue: {
    title: '変数に値を入れよう',
    program: program(`int x = 2;
int y = x;
x = 4;
Turtle 亀(x, y);`),
  },
  offset: {
    title: '定数を使って位置を求めよう',
    program: program(`const int center = 3;
int x = center + 2;
int y = center - 1;
Turtle 亀(x, y);`),
  },
  divide: {
    title: '整数の商と余りを調べよう',
    program: program(`int total = 3 * 3;
int x = total / 4;
int y = total % 4;
Turtle 亀(x, y);`),
  },
  precedence: {
    title: '計算の順番を比べよう',
    program: program(`int x = 1 + 2 * 2;
int y = (1 + 2) * 2;
Turtle 亀(x, y);`),
  },
  accumulate: {
    title: '変数の値を更新しよう',
    program: program(`int x = 2;
x = x + 1;
int y = x;
x += 2;
y -= 2;
Turtle 亀(x, y);`),
  },
  unitChange: {
    title: '値を一つずつ変えよう',
    program: program(`int x = 2;
int y = 4;
x++;
y--;
Turtle 亀(x, y);`),
  },
  rememberX: {
    title: '変数から値を取り出そう',
    program: program(`int x = 1;
int y = 4;
int start = x;
x = y - 1;
Turtle 亀(start, x);`),
    generation: edits('variableReference'),
  },
  constantGap: {
    title: '定数と変数で計算しよう',
    program: program(`const int center = 3;
int gap = 2;
int x = center - gap;
Turtle 亀(x, center);`),
    generation: edits('arithmeticOperator'),
  },
  grouping: {
    title: '整数の計算を考えよう',
    program: program(`int total = 5;
int x = total % 2;
Turtle 亀(x, total);`),
    generation: edits('arithmeticOperator'),
  },
  changeY: {
    title: '途中の値を使おう',
    program: program(`int y = 3;
int x = y;
y += 2;
Turtle 亀(x, y);`),
    generation: edits('assignmentOperator'),
  },
  unitY: {
    title: '座標を一つずつ変えよう',
    program: program(`int y = 4;
int x = y;
y--;
Turtle 亀(x, y);`),
    generation: edits('updateOperator'),
  },
  savedHeight: {
    title: '代入の順序を追おう',
    program: program(`int x = 3;
int y = 1;
int start = y;
y = x + 2;
Turtle 亀(y, start);`),
    generation: edits('variableReference'),
  },
  area: {
    title: 'まとまりの数を求めよう',
    program: program(`int rows = 2;
int x = rows * 3;
Turtle 亀(x, rows);`),
    generation: edits('arithmeticOperator'),
  },
  halves: {
    title: '整数の計算を追おう',
    program: program(`int total = 3;
int y = total / 2;
Turtle 亀(total, y);`),
    generation: edits('arithmeticOperator'),
  },
  shiftX: {
    title: '変数の変化を追おう',
    program: program(`int x = 4;
int y = x;
x -= 2;
Turtle 亀(x, y);`),
    generation: edits('assignmentOperator'),
  },
  unitX: {
    title: '一つずつ変わる値を追おう',
    program: program(`int x = 2;
int y = x;
x++;
Turtle 亀(x, y);`),
    generation: edits('updateOperator'),
  },
  width: {
    title: '横の位置を求めよう',
    program: program(`int width = 3;
int x = width + 1;
Turtle 亀(x, 2);`),
    generation: edits('arithmeticOperator'),
  },
  height: {
    title: '縦の位置を求めよう',
    program: program(`int y = 2;
y += 2;
Turtle 亀(1, y);`),
    generation: edits('assignmentOperator'),
  },
  singleStep: {
    title: '一つずつ位置を変えよう',
    program: program(`int x = 5;
x--;
Turtle 亀(x, 2);`),
    generation: edits('updateOperator'),
  },
  twoOffsets: {
    title: '同じ基準から位置を求めよう',
    program: program(`const int center = 3;
int x = center - 2;
int y = center + 1;
Turtle 亀(x, y);`),
    generation: edits('arithmeticOperator'),
  },
  tileGroups: {
    title: 'まとまりと残りを調べよう',
    program: program(`int total = 7;
int x = total / 3;
int y = total % 3;
Turtle 亀(x, y);`),
    generation: edits('arithmeticOperator'),
  },
  savedSteps: {
    title: '増減の途中で値を記録しよう',
    program: program(`int x = 2;
x++;
int y = x;
x++;
Turtle 亀(x, y);`),
    generation: edits('updateOperator'),
  },
  shiftBoth: {
    title: '二つの座標を更新しよう',
    program: program(`int x = 2;
int y = 3;
x += 1;
y -= x;
Turtle 亀(x, y);`),
    generation: edits('assignmentOperator'),
  },
  changingSum: {
    title: '二つの変数の移り変わりを追おう',
    program: program(`int x = 3;
int y = 1;
x += y;
y += 1;
x -= y;
Turtle 亀(x, y);`),
    generation: edits('assignmentOperator'),
  },
  betweenSteps: {
    title: '更新と代入の順を追おう',
    program: program(`int x = 3;
x--;
int y = x;
y++;
x++;
Turtle 亀(x, y);`),
    generation: edits('updateOperator'),
  },
  pairedCoordinates: {
    title: '計算の前後の位置を比べよう',
    program: program(`int x = 2;
int y = (x + 1) * 2;
x = y - 2;
Turtle 亀(x, y);`),
    generation: edits('arithmeticOperator'),
  },
} as const;
