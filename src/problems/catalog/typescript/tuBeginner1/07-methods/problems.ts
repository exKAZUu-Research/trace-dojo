import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptFunction1: {
    title: '関数を使おう(1)',
    program: `const 亀 = new Turtle(<0-4>, <0-5>);
二歩前に進める(亀);
亀.右を向く();
三歩前に進める(亀);

function 二歩前に進める(t: Turtle): void {
  t.前に進む();
  t.前に進む();
}

function 三歩前に進める(t: Turtle): void {
  t.前に進む();
  t.前に進む();
  t.前に進む();
}`,
  },
  typescriptFunction2: {
    title: '関数を使おう(2)',
    program: `const 亀 = new Turtle(<0-7>, <0-5>);
二歩前に進める(亀);
後ろを向く(亀);
亀.前に進む();

function 二歩前に進める(t: Turtle): void {
  t.前に進む();
  t.前に進む();
}

function 後ろを向く(t: Turtle): void {
  t.右を向く();
  t.右を向く();
}`,
  },
  typescriptFunction3: {
    title: '関数を使おう(3)',
    program: `const 亀 = new Turtle(<0-5>, <0-3>);
N歩前に進める(亀, <3-5>);
亀.右を向く();
N歩前に進める(亀, 2);

function N歩前に進める(t: Turtle, n: number): void {
  for (let i = 0; i < n; i++) {
    t.前に進む();
  }
}`,
  },
  typescriptFunction4: {
    title: '関数を使おう(4)',
    program: `const 亀 = new Turtle(<0-3>, <0-5>);
二歩前に進める(亀);
亀.右を向く();
四歩前に進める(亀);

function 二歩前に進める(t: Turtle): void {
  t.前に進む();
  t.前に進む();
}

function 四歩前に進める(t: Turtle): void {
  二歩前に進める(t);
  二歩前に進める(t);
}`,
  },
  typescriptFunction5: {
    title: '関数を使おう(5)',
    program: `const 亀 = new Turtle(<0-4>, <0-6>);
正方形を描く(亀);
亀.後に戻る();
亀.後に戻る();
正方形を描く(亀);

function 正方形を描く(t: Turtle): void {
  for (let i = 0; i < 3; i++) {
    t.前に進む();
    t.右を向く();
  }
}`,
  },
  typescriptReturn1: {
    title: 'return文を使おう(1)',
    program: `const 亀 = new Turtle(<0-7>, 0);
const x = 二倍する(<1-4>);
N歩前に進める(亀, x);

function N歩前に進める(t: Turtle, n: number): void {
  for (let i = 0; i < n; i++) {
    t.前に進む();
  }
}

function 二倍する(a: number): number {
  return a * 2;
}`,
  },
  typescriptReturn2: {
    title: 'return文を使おう(2)',
    program: `const 亀 = new Turtle(0, <0-3>);
let x = 二倍する(2);
N歩前に進める(亀, x);
亀.右を向く();
x = 二倍する(x - <1-3>);
N歩前に進める(亀, x);

function N歩前に進める(t: Turtle, n: number): void {
  for (let i = 0; i < n; i++) {
    t.前に進む();
  }
}

function 二倍する(a: number): number {
  return a * 2;
}`,
  },
  typescriptReturn3: {
    title: 'return文を使おう(3)',
    program: `const 亀 = new Turtle(<0-7>, 0);
N歩前に進める(亀, 加算する(1, <1-3>));
N歩前に進める(亀, 加算する(1, 2));

function N歩前に進める(t: Turtle, n: number): void {
  for (let i = 0; i < n; i++) {
    t.前に進む();
  }
}

function 加算する(a: number, b: number): number {
  return a + b;
}`,
  },
  typescriptReturn4: {
    title: 'return文を使おう(4)',
    program: `const 亀 = new Turtle(<0-3>, <0-5>);
for (let i = 0; i < 3; i++) {
  if (偶数か(i)) {
    亀.右を向く();
    二歩前に進める(亀);
  } else {
    二歩前に進める(亀);
    亀.右を向く();
    亀.右を向く();
  }
}

function 二歩前に進める(t: Turtle): void {
  t.前に進む();
  t.前に進む();
}

function 偶数か(a: number): boolean {
  return a % 2 === 0;
}`,
  },
  typescriptReturn5: {
    title: 'return文を使おう(5)',
    program: `const 亀 = new Turtle(<0-5>, 0);
for (let i = 0; i < 3; i++) {
  for (let j = 0; j < 3; j++) {
    if (大きいか(i, j)) {
      亀.右を向く();
    } else {
      二歩前に進める(亀);
    }
  }
  亀.右を向く();
}

function 二歩前に進める(t: Turtle): void {
  t.前に進む();
  t.前に進む();
}

function 大きいか(a: number, b: number): boolean {
  return a > b;
}`,
  },
  typescriptChallengeI7ValueSnapshot: {
    title: '引数に渡した値',
    program: `const 亀 = new Turtle(<0-6>, <0-4>);
const n = 1;
advance(亀, n);
for (let i = 0; i < n; i++) {
  亀.前に進む();
}
亀.右を向く();
亀.前に進む();

function advance(t: Turtle, n: number): void {
  n++;
  for (let j = 0; j < n; j++) {
    t.前に進む();
  }
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7ObjectMutation: {
    title: '渡した亀の向き',
    program: `const 亀 = new Turtle(<0-5>, <0-5>);
corner(亀);
亀.前に進む();
corner(亀);
亀.後に戻る();

function corner(t: Turtle): void {
  t.前に進む();
  t.右を向く();
  t.前に進む();
  t.後に戻る();
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7ReturnedBudget: {
    title: '返された残り',
    program: `const 亀 = new Turtle(<0-5>, <0-6>);
const remaining = consume(亀, 3);
亀.右を向く();
for (let i = 0; i < remaining; i++) {
  亀.前に進む();
}

function consume(t: Turtle, budget: number): number {
  t.前に進む();
  budget--;
  return budget;
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7EarlyReturnGuard: {
    title: 'すぐ戻る呼び出し',
    program: `const 亀 = new Turtle(<0-6>, <0-5>);
guarded(亀, 0);
亀.右を向く();
guarded(亀, 1);
亀.前に進む();
亀.左を向く();
亀.前に進む();

function guarded(t: Turtle, enabled: number): void {
  if (enabled === 0) {
    return;
  }
  t.前に進む();
  t.左を向く();
  t.前に進む();
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7ArgumentOrder: {
    title: '二つの引数の順番',
    program: `const x = difference(<3-7>, 2);
const y = difference(x, <0-2>);
const 亀 = new Turtle(x, y);
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();

function difference(left: number, right: number): number {
  const result = left - right;
  return result;
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7NestedComposition: {
    title: '戻り値を次の呼び出しへ',
    program: `const 亀 = new Turtle(<0-6>, <0-4>);
travel(亀, <2-4>);
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();

function travel(t: Turtle, request: number): void {
  const count = reduce(request);
  for (let i = 0; i < count; i++) {
    t.前に進む();
  }
}

function reduce(n: number): number {
  return n - 1;
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7ReturnSkipsSuffix: {
    title: '途中で戻る関数',
    program: `const 亀 = new Turtle(<0-6>, <0-5>);
visit(亀, 1);
亀.右を向く();
visit(亀, 2);
亀.前に進む();
亀.左を向く();

function visit(t: Turtle, n: number): void {
  t.前に進む();
  if (n === 1) {
    return;
  }
  t.左を向く();
  t.前に進む();
  t.後に戻る();
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7LocalShadow: {
    title: '同じ名前の別の変数',
    program: `const 亀 = new Turtle(<0-6>, <0-5>);
const count = 1;
localWalk(亀);
亀.右を向く();
for (let i = 0; i < count; i++) {
  亀.前に進む();
}

function localWalk(t: Turtle): void {
  let count = 2;
  for (let j = 0; j < count; j++) {
    t.前に進む();
  }
  count = 0;
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7PredicateAction: {
    title: '判定を返す関数',
    program: `const 亀 = new Turtle(<0-6>, <0-6>);
for (let i = 1; i < 4; i++) {
  const turn = reaches(i, 2);
  if (turn) {
    亀.右を向く();
  } else {
    亀.前に進む();
  }
}
亀.後に戻る();

function reaches(value: number, target: number): boolean {
  return value === target;
}`,
    generation: generation.methods,
  },
  typescriptChallengeI7CarriedReturn: {
    title: '戻り値をもう一度渡す',
    program: `const 亀 = new Turtle(<1-7>, <0-4>);
let count = next(1);
count = next(count);
for (let i = 0; i < count; i++) {
  亀.前に進む();
}
亀.左を向く();
亀.前に進む();

function next(n: number): number {
  const result = n + 1;
  return result;
}`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
