export const problems = {
  copy: {
    title: '値を写してから元の変数を変えよう',
    program: `let x = 1;
let y = x;
x = 3;
const 亀 = new Turtle(x, y);`,
  },
  sum: {
    title: '足し算と引き算で位置を決めよう',
    program: `const n = 3;
const x = n + 2;
const y = n - 1;
const 亀 = new Turtle(x, y);`,
  },
  remainder: {
    title: '掛け算の結果を割って余りも求めよう',
    program: `const n = 3 * 4;
const x = n / 3;
const y = n % 5;
const 亀 = new Turtle(x, y);`,
  },
  priority: {
    title: 'かっこの有無で結果を比べよう',
    program: `const x = 1 + 2 * 2;
const y = (1 + 2) * 2;
const 亀 = new Turtle(x, y);`,
  },
  update: {
    title: '自分の値を使う代入と短い書き方を比べよう',
    program: `let x = 2;
let y = 3;
x = x + 2;
y += 2;
const 亀 = new Turtle(x, y);`,
  },
  remember: {
    title: '変更する前の値を残そう',
    program: `let y = 4;
let x = y;
y = 2;
const 亀 = new Turtle(x, y);`,
  },
  difference: {
    title: '二つの数の和と差を求めよう',
    program: `const a = 4;
const b = 2;
const x = a + b;
const y = a - b;
const 亀 = new Turtle(x, y);`,
  },
  share: {
    title: '等分した数と余りを使おう',
    program: `const n = 5 * 2;
const x = n % 4;
const y = n / 2;
const 亀 = new Turtle(x, y);`,
  },
  group: {
    title: '先に足す式を作ろう',
    program: `const x = (2 + 1) * 2;
const y = 2 + 1 * 2;
const 亀 = new Turtle(x, y);`,
  },
  increase: {
    title: '横の値を増やして縦の値を減らそう',
    program: `let x = 1;
let y = 6;
x += 3;
y = y - 1;
const 亀 = new Turtle(x, y);`,
  },
  keep: {
    title: '上書きする前の数を写そう',
    program: `let x = 4;
let y = 1;
let n = x;
x = y;
y = n;
const 亀 = new Turtle(x, y);`,
  },
  offset: {
    title: '基準の数から二つの位置を計算しよう',
    program: `const n = 4;
const x = n - 3;
const y = n + 1;
const 亀 = new Turtle(x, y);`,
  },
  split: {
    title: '積を割って横と縦の値を求めよう',
    program: `const n = 6 * 3;
const x = n / 6;
const y = n % 7;
const 亀 = new Turtle(x, y);`,
  },
  subtract: {
    title: '引き算と掛け算の順番を変えよう',
    program: `const x = 5 - 2 * 2;
const y = (5 - 2) * 2;
const 亀 = new Turtle(x, y);`,
  },
  decrease: {
    title: '二通りの書き方で値を減らそう',
    program: `let x = 5;
let y = 6;
x = x - 2;
y -= 2;
const 亀 = new Turtle(x, y);`,
  },
  exchange: {
    title: '二つの変数の中身を入れ替えよう',
    program: `let x = 2;
let y = 5;
let n = y;
y = x;
x = n;
const 亀 = new Turtle(x, y);`,
  },
  combine: {
    title: '和からもう一つの値を求めよう',
    program: `const a = 2;
const b = 3;
const x = a + b;
const y = x - 1;
const 亀 = new Turtle(x, y);`,
  },
  product: {
    title: '積の余りと商を求めよう',
    program: `const n = 4 * 4;
const x = n % 6;
const y = n / 4;
const 亀 = new Turtle(x, y);`,
  },
  brackets: {
    title: '先に引く場合と後で引く場合を比べよう',
    program: `const x = (4 - 1) * 2;
const y = 4 - 1 * 2;
const 亀 = new Turtle(x, y);`,
  },
  double: {
    title: '値を二倍にして位置を決めよう',
    program: `let x = 2;
let y = 3;
x = x * 2;
y *= 2;
const 亀 = new Turtle(x, y);`,
  },
};
