export const problems = {
  copy: {
    title: '変数を使おう',
    program: `let x = 1;
let y = x;
x = 3;
const 亀 = new Turtle(x, y);`,
  },
  sum: {
    title: '定数と足し算・引き算',
    program: `const n = 3;
const x = n + 2;
const y = n - 1;
const 亀 = new Turtle(x, y);`,
  },
  remainder: {
    title: '掛け算と割り算',
    program: `const n = 3 * 4;
const x = n / 3;
const y = n % 5;
const 亀 = new Turtle(x, y);`,
  },
  priority: {
    title: '演算の優先順位',
    program: `const x = 1 + 2 * 2;
const y = (1 + 2) * 2;
const 亀 = new Turtle(x, y);`,
  },
  update: {
    title: '変数の値を更新しよう',
    program: `let x = 2;
let y = 3;
x = x + 2;
y += 2;
const 亀 = new Turtle(x, y);`,
  },
  remember: {
    title: '変数を使おう',
    program: `let y = 4;
let x = y;
y = 2;
const 亀 = new Turtle(x, y);`,
  },
  difference: {
    title: '定数を使って計算しよう（1）',
    program: `const a = 4;
const b = 2;
const x = a + b;
const y = a - b;
const 亀 = new Turtle(x, y);`,
  },
  share: {
    title: '定数を使って計算しよう（2）',
    program: `const n = 5 * 2;
const x = n % 4;
const y = n / 2;
const 亀 = new Turtle(x, y);`,
  },
  group: {
    title: '演算の優先順位',
    program: `const x = (2 + 1) * 2;
const y = 2 + 1 * 2;
const 亀 = new Turtle(x, y);`,
  },
  increase: {
    title: '変数の値を更新しよう',
    program: `let x = 1;
let y = 6;
x += 3;
y = y - 1;
const 亀 = new Turtle(x, y);`,
  },
  keep: {
    title: '変数を使おう',
    program: `let x = 4;
let y = 1;
let n = x;
x = y;
y = n;
const 亀 = new Turtle(x, y);`,
  },
  offset: {
    title: '定数を使って計算しよう（1）',
    program: `const n = 4;
const x = n - 3;
const y = n + 1;
const 亀 = new Turtle(x, y);`,
  },
  split: {
    title: '定数を使って計算しよう（2）',
    program: `const n = 6 * 3;
const x = n / 6;
const y = n % 7;
const 亀 = new Turtle(x, y);`,
  },
  subtract: {
    title: '演算の優先順位',
    program: `const x = 5 - 2 * 2;
const y = (5 - 2) * 2;
const 亀 = new Turtle(x, y);`,
  },
  decrease: {
    title: '変数の値を更新しよう',
    program: `let x = 5;
let y = 6;
x = x - 2;
y -= 2;
const 亀 = new Turtle(x, y);`,
  },
  exchange: {
    title: '変数を使おう',
    program: `let x = 2;
let y = 5;
let n = y;
y = x;
x = n;
const 亀 = new Turtle(x, y);`,
  },
  combine: {
    title: '定数を使って計算しよう（1）',
    program: `const a = 2;
const b = 3;
const x = a + b;
const y = x - 1;
const 亀 = new Turtle(x, y);`,
  },
  product: {
    title: '定数を使って計算しよう（2）',
    program: `const n = 4 * 4;
const x = n % 6;
const y = n / 4;
const 亀 = new Turtle(x, y);`,
  },
  brackets: {
    title: '演算の優先順位',
    program: `const x = (4 - 1) * 2;
const y = 4 - 1 * 2;
const 亀 = new Turtle(x, y);`,
  },
  double: {
    title: '変数の値を更新しよう',
    program: `let x = 2;
let y = 3;
x = x * 2;
y *= 2;
const 亀 = new Turtle(x, y);`,
  },
};
