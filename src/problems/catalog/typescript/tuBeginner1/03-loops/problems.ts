import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptWhile1: {
    title: 'while文を使おう(1)',
    program: `const 亀 = new Turtle(<0-7>, <0-3>);
let i = <0-2>;
while (i < <3-5>) {
  亀.前に進む();
  i++;
}`,
  },
  typescriptWhile2: {
    title: 'while文を使おう(2)',
    program: `const 亀 = new Turtle(<0-6>, <0-6>);
let i = 0;
while (i < <2-3>) {
  i++;
  亀.前に進む();
  亀.右を向く();
}`,
  },
  typescriptWhile3: {
    title: 'while文を使おう(3)',
    program: `const 亀 = new Turtle(<0-5>, <0-5>);
亀.右を向く();
let i = <3-5>;
while (i > 1) {
  亀.前に進む();
  亀.前に進む();
  亀.左を向く();
  i--;
}`,
  },
  typescriptWhile4: {
    title: 'while文を使おう(4)',
    program: `const 亀 = new Turtle(<0-4>, <0-4>);
let i = <0-2>;
while (i < <2-4>) {
  亀.前に進む();
  亀.右を向く();
  亀.前に進む();
  亀.左を向く();
  i++;
}`,
  },
  typescriptFor1: {
    title: 'for文を使おう(1)',
    program: `const 亀 = new Turtle(<0-7>, <0-3>);
for (let i = <0-2>; i < <3-5>; i++) {
  亀.前に進む();
}`,
  },
  typescriptFor2: {
    title: 'for文を使おう(2)',
    program: `const 亀 = new Turtle(<0-6>, <0-6>);
let i = 0;
for (; i < <2-3>;) {
  亀.前に進む();
  亀.右を向く();
  i++;
}`,
  },
  typescriptFor3: {
    title: 'for文を使おう(3)',
    program: `const 亀 = new Turtle(<0-5>, <0-5>);
let i = 1;
for (; i < <3-5>;) {
  亀.前に進む();
  亀.右を向く();
  i++;
}
亀.後に戻る();`,
  },
  typescriptFor4: {
    title: 'for文を使おう(4)',
    program: `let x = 0;
for (let i = 2; i <= <3-6>; i++) {
  x += i;
}
x = Math.floor(x / 3);
const 亀 = new Turtle(x + 1, <0-6>);
亀.前に進む();`,
  },
  typescriptFor5: {
    title: 'for文を使おう(5)',
    program: `let a = <0-6>;
let b = <96-102>;
for (let i = <3-6>; i > 0; i--) {
  a += i;
  b -= i;
}
a = Math.floor(a / 4);
b = Math.floor(b / 5);
const 亀 = new Turtle(a % 6, b % 6);
亀.前に進む();`,
  },
  typescriptFor6: {
    title: 'for文を使おう(6)',
    program: `const 亀 = new Turtle(<2-5>, <0-4>);
let sum = 0;
for (let i = 1; i <= <4-6>; i++) {
  sum += i;
  亀.前に進む();
  亀.左を向く();
}
for (let i = Math.floor(sum / 4); i >= 0; i--) {
  亀.前に進む();
  亀.前に進む();
  亀.右を向く();
}`,
  },
  typescriptChallengeI3CountdownRetreat: {
    title: '減っていくカウンター',
    program: `const t = new Turtle(<0-6>, <0-4>);
t.前に進む();
t.前に進む();
t.前に進む();
for (let i = 2; i > 0; i--) {
  t.後に戻る();
}
t.右を向く();
t.前に進む();`,
    generation: generation.loops,
  },
  typescriptChallengeI3StrideCounter: {
    title: '飛び飛びに数える',
    program: `const t = new Turtle(<0-5>, <0-6>);
for (let i = 0; i < 5; i += 2) {
  t.前に進む();
  t.右を向く();
}
t.後に戻る();`,
    generation: generation.loops,
  },
  typescriptChallengeI3ConsumedBudget: {
    title: 'まとめて使う残り',
    program: `const t = new Turtle(<0-6>, <0-4>);
let budget = 5;
while (budget > 0) {
  t.前に進む();
  budget -= 2;
}
t.右を向く();
t.前に進む();`,
    generation: generation.loops,
  },
  typescriptChallengeI3AccumulatedOrigin: {
    title: '計算してから出発',
    program: `let sum = <0-4>;
for (let i = 1; i < 3; i++) {
  sum += i;
}
const y = sum - <1-4>;
const t = new Turtle(sum, y);
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.loops,
  },
  typescriptChallengeI3MultiplicativeStop: {
    title: '掛け算で増えるカウンター',
    program: `const t = new Turtle(<0-6>, <0-4>);
let n = 1;
while (n < 8) {
  t.前に進む();
  n *= 2;
}
t.右を向く();
t.前に進む();`,
    generation: generation.loops,
  },
  typescriptChallengeI3ChainedLoops: {
    title: '続けて使うカウンター',
    program: `const t = new Turtle(<0-5>, <0-5>);
let n = 3;
while (n > 1) {
  t.前に進む();
  n--;
}
t.右を向く();
while (n < 3) {
  t.前に進む();
  n++;
}`,
    generation: generation.loops,
  },
  typescriptChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `const t = new Turtle(<1-7>, <0-4>);
let i = 0;
let limit = <4-6>;
while (i < limit) {
  t.前に進む();
  i++;
  limit--;
}
t.左を向く();
t.前に進む();`,
    generation: generation.loops,
  },
  typescriptChallengeI3PreupdatedBudget: {
    title: '先に減らすカウンター',
    program: `const t = new Turtle(<0-6>, <2-7>);
let remaining = 2;
while (remaining > 0) {
  remaining--;
  t.後に戻る();
  t.左を向く();
}
t.前に進む();
t.右を向く();`,
    generation: generation.loops,
  },
  typescriptChallengeI3RemainderOrigin: {
    title: '合計の余りから出発',
    program: `let sum = <1-7>;
for (let i = 1; i <= 2; i++) {
  sum += i * 2;
}
const x = sum % 3;
const y = Math.floor(sum / 3);
const t = new Turtle(x, y);
t.前に進む();
t.右を向く();
t.前に進む();`,
    generation: generation.loops,
  },
  typescriptChallengeI3ZeroPassSection: {
    title: '実行されない区間',
    program: `const t = new Turtle(<0-5>, <0-6>);
t.前に進む();
for (let i = 3; i < 2; i++) {
  t.後に戻る();
}
t.右を向く();
for (let j = 0; j < 2; j++) {
  t.前に進む();
}
t.左を向く();`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
