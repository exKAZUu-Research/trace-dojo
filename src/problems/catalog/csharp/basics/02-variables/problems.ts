import { generation } from '../generation';

export const problems = {
  copy: {
    title: '変数の値を写そう',
    program: `int x = 2;
int y = x;
x = 4;
Turtle 亀 = new Turtle(x, y);`,
  },
  offset: {
    title: '定数を使って足し算と引き算をしよう',
    program: `const int Center = 3;
int x = Center + 2;
int y = Center - 1;
Turtle 亀 = new Turtle(x, y);`,
  },
  divide: {
    title: '掛け算と整数の割り算で商と余りを求めよう',
    program: `int blocks = 2 * 5;
int groups = blocks / 3;
int remaining = blocks % 3;
Turtle 亀 = new Turtle(groups, remaining);`,
  },
  precedence: {
    title: '括弧と計算の順序を確かめよう',
    program: `int x = 1 + 2 * 2;
int y = (1 + 2) * 2;
Turtle 亀 = new Turtle(x, y);`,
  },
  update: {
    title: '変数の値を使って更新しよう',
    program: `int x = 2;
x = x + 1;
int y = x;
y += 2;
x -= 1;
Turtle 亀 = new Turtle(x, y);`,
  },
  increment: {
    title: '値を一つずつ増減しよう',
    program: `int x = 2;
int y = 5;
x++;
y--;
Turtle 亀 = new Turtle(x, y);`,
  },
  remember: {
    generation: generation('variableReference'),
    title: '更新前の値を使おう',
    program: `int x = 1;
int y = 3;
int start = y;
y = x;
Turtle 亀 = new Turtle(start, y);`,
  },
  distance: {
    generation: generation('arithmeticOperator'),
    title: '基準からの距離を計算しよう',
    program: `const int Center = 3;
int x = Center - 2;
Turtle 亀 = new Turtle(x, Center);`,
  },
  leftover: {
    generation: generation('arithmeticOperator'),
    title: '整数を分けて座標を求めよう',
    program: `int blocks = 11;
int x = blocks % 4;
Turtle 亀 = new Turtle(x, 2);`,
  },
  adjust: {
    generation: generation('assignmentOperator'),
    title: '元の値を使って座標を変えよう',
    program: `int x = 3;
x += 2;
Turtle 亀 = new Turtle(x, 1);`,
  },
  singleStep: {
    generation: generation('updateOperator'),
    title: '座標を一つ変えよう',
    program: `int y = 3;
y--;
Turtle 亀 = new Turtle(1, y);`,
  },
  savedPosition: {
    generation: generation('variableReference'),
    title: '変数を写してから更新しよう',
    program: `int x = 2;
int y = 5;
int saved = x;
x = 3;
Turtle 亀 = new Turtle(saved, y - x);`,
  },
  groupSize: {
    generation: generation('arithmeticOperator'),
    title: '整数を等分しよう',
    program: `int steps = 10;
int x = steps / 3;
Turtle 亀 = new Turtle(x, 2);`,
  },
  grouped: {
    generation: generation('arithmeticOperator'),
    title: '括弧を含む式を計算しよう',
    program: `int y = (2 + 1) * 2;
Turtle 亀 = new Turtle(3, y);`,
  },
  reduce: {
    generation: generation('assignmentOperator'),
    title: '変数をまとめて更新しよう',
    program: `int y = 4;
y -= 2;
Turtle 亀 = new Turtle(1, y);`,
  },
  nextPosition: {
    generation: generation('updateOperator'),
    title: '座標の変化を追おう',
    program: `int x = 4;
x++;
Turtle 亀 = new Turtle(x, 3);`,
  },
  combine: {
    generation: generation('arithmeticOperator'),
    title: '二つの値を使って計算しよう',
    program: `int start = 3;
int distance = 2;
int x = start + distance;
Turtle 亀 = new Turtle(x, start);`,
  },
  scale: {
    generation: generation('arithmeticOperator'),
    title: '一組の長さから位置を求めよう',
    program: `int width = 2;
int x = width * 3;
Turtle 亀 = new Turtle(x, width);`,
  },
  adjustY: {
    generation: generation('assignmentOperator'),
    title: '座標の更新を追おう',
    program: `int y = 3;
y -= 1;
Turtle 亀 = new Turtle(4, y);`,
  },
  split: {
    generation: generation('arithmeticOperator'),
    title: '商と余りを別々に使おう',
    program: `int blocks = 14;
int rows = blocks / 4;
int extra = blocks % 4;
Turtle 亀 = new Turtle(rows, extra);`,
  },
  priority: {
    generation: generation('arithmeticOperator'),
    title: '計算のまとまりを考えよう',
    program: `int width = 2;
int x = (width + 1) * 2;
int y = 1 + width * 2;
Turtle 亀 = new Turtle(x, y);`,
  },
  savedValue: {
    generation: generation('updateOperator'),
    title: '更新前後の値を使い分けよう',
    program: `int x = 3;
int y = x;
x--;
y++;
Turtle 亀 = new Turtle(x, y);`,
  },
  linkedUpdates: {
    generation: generation('assignmentOperator'),
    title: '先に変えた値を使って更新しよう',
    program: `int x = 2;
int y = 3;
x += 1;
y -= x;
Turtle 亀 = new Turtle(x, y);`,
  },
  exchange: {
    generation: generation('variableReference'),
    title: '変数を入れ替えて位置を調整しよう',
    program: `int x = 2;
int y = 4;
int saved = x;
x = y;
y = saved;
x++;
Turtle 亀 = new Turtle(x, y);`,
  },
  twoOffsets: {
    generation: generation('updateOperator'),
    title: '二つの座標を順に更新しよう',
    program: `int x = 2;
int y = 3;
y--;
x += y;
x++;
Turtle 亀 = new Turtle(x, y);`,
  },
  stepSize: {
    generation: generation('assignmentOperator'),
    title: '変化する幅を座標に反映しよう',
    program: `int width = 1;
int x = 3;
int y = 2;
x -= width;
width++;
y += width;
Turtle 亀 = new Turtle(x, y);`,
  },
} as const;
