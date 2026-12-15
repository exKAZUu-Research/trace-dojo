const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const updates = [...arithmetic, { selector: 'assignmentOperator' }] as const;
const unitUpdates = [{ selector: 'updateOperator' }] as const;
const copies = [{ selector: 'variableReference' }] as const;
const declarations = [{ selector: 'declarationKeyword', context: 'reassignedVariable' }] as const;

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
x = x + y;
y += 2;
x -= 1;
const 亀 = new Turtle(x, y);`,
  },
  incrementAndDecrement: {
    title: '変数を1ずつ増減しよう',
    program: `let x = 2;
let y = 5;
x++;
y--;
const 亀 = new Turtle(x, y);`,
  },
  remember: {
    generation: { fillInBlank: declarations },
    title: '変数を使おう',
    program: `let y = 4;
let x = y;
y = 2;
const 亀 = new Turtle(x, y);`,
  },
  difference: {
    generation: { fillInBlank: arithmetic },
    title: '定数を使って計算しよう（1）',
    program: `const a = 4;
const b = 2;
const x = a + b;
const y = a - b;
const 亀 = new Turtle(x, y);`,
  },
  share: {
    generation: { fillInBlank: arithmetic },
    title: '定数を使って計算しよう（2）',
    program: `const n = 5 * 2;
const x = n % 4;
const y = n / 2;
const 亀 = new Turtle(x, y);`,
  },
  group: {
    generation: { fillInBlank: arithmetic },
    title: '演算の優先順位',
    program: `const x = (2 + 1) * 2;
const y = 2 + 1 * 2;
const 亀 = new Turtle(x, y);`,
  },
  increase: {
    generation: { fillInBlank: updates },
    title: '変数の値を更新しよう',
    program: `let x = 1;
let y = 6;
x += 3;
y = y - 1;
const 亀 = new Turtle(x, y);`,
  },
  increment: {
    generation: { fillInBlank: unitUpdates },
    title: '変数の変化を追おう',
    program: `let x = 2;
const y = 4;
x++;
const 亀 = new Turtle(x, y);`,
  },
  keep: {
    generation: { bugFix: copies },
    title: '変数を使おう',
    program: `let x = 4;
const y = 1;
const saved = x;
x = x - y;
const 亀 = new Turtle(x, saved);`,
  },
  offset: {
    generation: { bugFix: arithmetic },
    title: '定数を使って計算しよう（1）',
    program: `const n = 4;
const x = n - 3;
const y = n + 1;
const 亀 = new Turtle(x, y);`,
  },
  split: {
    generation: { bugFix: arithmetic },
    title: '定数を使って計算しよう（2）',
    program: `const n = 6 * 3;
const x = n / 6;
const y = n % 7;
const 亀 = new Turtle(x, y);`,
  },
  subtract: {
    generation: { bugFix: arithmetic },
    title: '演算の優先順位',
    program: `const x = 5 - 2 * 2;
const y = (5 - 2) * 2;
const 亀 = new Turtle(x, y);`,
  },
  decrease: {
    generation: { bugFix: declarations },
    title: '変数の値を更新しよう',
    program: `let x = 5;
let y = 6;
x = x - 2;
y -= 2;
const 亀 = new Turtle(x, y);`,
  },
  decrement: {
    generation: { bugFix: unitUpdates },
    title: '変数の変化を追おう',
    program: `const x = 2;
let y = 4;
y--;
const 亀 = new Turtle(x, y);`,
  },
  exchange: {
    generation: { fillInBlank: copies, bugFix: copies },
    title: '変数を使おう',
    program: `let x = 2;
let y = 5;
let temp = y;
y = x;
x = temp;
const 亀 = new Turtle(x, y);`,
  },
  combine: {
    generation: { fillInBlank: arithmetic, bugFix: arithmetic },
    title: '定数を使って計算しよう（1）',
    program: `const a = 2;
const b = 3;
const x = a + b;
const y = x - 1;
const 亀 = new Turtle(x, y);`,
  },
  product: {
    generation: { fillInBlank: arithmetic, bugFix: arithmetic },
    title: '定数を使って計算しよう（2）',
    program: `const n = 4 * 4;
const x = n % 6;
const y = n / 4;
const 亀 = new Turtle(x, y);`,
  },
  brackets: {
    generation: { fillInBlank: arithmetic, bugFix: arithmetic },
    title: '演算の優先順位',
    program: `const x = (4 - 1) * 2;
const y = 4 - 1 * 2;
const 亀 = new Turtle(x, y);`,
  },
  double: {
    generation: { fillInBlank: unitUpdates, bugFix: unitUpdates },
    title: '変数の値を更新しよう',
    program: `let x = 2;
let y = 3;
x++;
y += x;
const 亀 = new Turtle(x, y);`,
  },
  savedValue: {
    generation: { fillInBlank: declarations, bugFix: declarations },
    title: '変数の値を追おう（1）',
    program: `let x = 2;
const n = 3;
const savedX = x;
x += n;
const y = n - savedX;
const 亀 = new Turtle(x, y);`,
  },
  linkedUpdates: {
    generation: { fillInBlank: unitUpdates, bugFix: unitUpdates },
    title: '変数の値を追おう（2）',
    program: `let x = 2;
let y = 5;
x++;
y--;
y -= x;
const 亀 = new Turtle(x, y);`,
  },
  pairedPositions: {
    generation: { fillInBlank: updates, bugFix: arithmetic },
    title: '変数と亀の位置を追おう（1）',
    program: `let x = 1;
let y = 2;
const dx = y + 1;
const dy = x * 2;
const 亀1 = new Turtle(x, y);
亀1.前に進む();
x += dx;
y += dy;
const 亀2 = new Turtle(x, y);
亀2.右を向く();
亀2.前に進む();`,
  },
  groupedUpdates: {
    generation: { fillInBlank: arithmetic, bugFix: arithmetic },
    title: '計算の順番と変数の値を追おう',
    program: `const a = 2;
const b = 3;
const total = (a + b) * 2;
const part = a + b * 2;
let x = total % 6;
let y = part / 2;
const step = total - part;
x -= step;
y += step;
const 亀 = new Turtle(x, y);`,
  },
  coordinateSwap: {
    generation: { fillInBlank: copies, bugFix: unitUpdates },
    title: '変数と亀の位置を追おう（2）',
    program: `let x = 1;
let y = 4;
const 亀1 = new Turtle(x, y);
const saved = x;
x = y;
y = saved;
x++;
y += 2;
const 亀2 = new Turtle(x, y);
亀1.前に進む();
亀2.後に戻る();`,
  },
} as const;
