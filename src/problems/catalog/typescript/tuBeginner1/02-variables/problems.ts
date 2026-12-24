import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptSquare1: {
    title: '図形を描こう(1)',
    program: `const 亀 = new Turtle(<0-6>, <0-6>);
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  typescriptSquare2: {
    title: '図形を描こう(2)',
    program: `const 亀 = new Turtle(<1-4>, <2-5>);
亀.右を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  typescriptSquare3: {
    title: '図形を描こう(3)',
    program: `const 亀 = new Turtle(<0-4>, <1-5>);
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
  },
  typescriptVariable1: {
    title: '変数を使おう(1)',
    program: `const x = <1-6>;
const 亀 = new Turtle(x, <0-6>);
亀.前に進む();`,
  },
  typescriptVariable2: {
    title: '変数を使おう(2)',
    program: `let b = <1-4>;
b = b + 2;
const 亀 = new Turtle(b, <1-5>);
亀.後に戻る();`,
  },
  typescriptVariable3: {
    title: '変数を使おう(3)',
    program: `let y = <2-6>;
y = y - 1;
const x = y + 2;
const 亀 = new Turtle(x, y);
亀.左を向く();
亀.前に進む();`,
  },
  typescriptVariable4: {
    title: '変数を使おう(4)',
    program: `let a = <1-4>;
a = a * 2;
const b = a - 1;
const 亀 = new Turtle(b, a - 2);
亀.右を向く();
亀.前に進む();`,
  },
  typescriptVariable5: {
    title: '変数を使おう(5)',
    program: `let x = <2-6>;
x += 3;
let y = x * 2;
y = Math.floor(y / 4);
const 亀 = new Turtle(x - 4, y);
亀.右を向く();
亀.前に進む();`,
  },
  typescriptVariable6: {
    title: '変数を使おう(6)',
    program: `const p = <1-4>;
const q = p + 2;
const r = q * 2 - 5;
const 亀 = new Turtle(q, r);
亀.左を向く();
亀.前に進む();`,
  },
  typescriptVariable7: {
    title: '変数を使おう(7)',
    program: `let x = <1-3>;
const y = (x * 3) - <1-4>;
const z = Math.floor((x + y) / 2);
x = z + 1;
const 亀 = new Turtle(x, y);
亀.右を向く();
亀.前に進む();`,
  },
  typescriptVariable8: {
    title: '変数を使おう(8)',
    program: `let x = <1-3>;
let y = (x * 4) + <1-5>;
const z = (y * 2) - x;
x = Math.floor(z / 5);
y = (y + z) % 6;
const 亀 = new Turtle(x, y);
亀.後に戻る();`,
  },
  typescriptVariable9: {
    title: '変数を使おう(9)',
    program: `let x = <1-4>;
let y = (x * 3) + 2;
const z = (y * 2) - (x * 4);
x = (Math.floor(z / 3) + x) % 6;
y = (x + y) % 6;
const 亀 = new Turtle(x, y);
亀.右を向く();
亀.前に進む();`,
  },
  typescriptVariable10: {
    title: '変数を使おう(10)',
    program: `let x = <1-4>;
let y = (x * 4) - 1;
const z = y + (x * 2);
const w = (z - x) % 4;
x = (Math.floor(z / 2) + w) % 6;
y = ((x * 2) + y) % 5;
const 亀 = new Turtle(x, y);
亀.右を向く();
亀.前に進む();`,
  },
  typescriptChallengeI2CopiedHeight: {
    title: '写した後で下げる高さ',
    program: `let y = <3-6>;
const x = y;
y -= <2-4>;
const t = new Turtle(x, y);
t.前に進む();
t.右を向く();
t.前に進む();
t.後に戻る();
t.左を向く();
t.前に進む();`,
    generation: generation.variables,
  },
  typescriptChallengeI2CoordinateExchange: {
    title: '座標を入れ替える',
    program: `let x = <4-7>;
let y = <1-4>;
const saved = x;
x = y;
y = saved;
const t = new Turtle(x, y);
t.右を向く();
t.前に進む();
t.前に進む();
t.左を向く();
t.後に戻る();
t.後に戻る();`,
    generation: generation.variables,
  },
  typescriptChallengeI2KeptValue: {
    title: '取っておいた値から作り直す',
    program: `let value = <4-8>;
const kept = value - 4;
value = Math.floor(value / 2);
value = kept + 3;
const t = new Turtle(kept, value);
t.後に戻る();
t.右を向く();
t.前に進む();
t.前に進む();
t.左を向く();`,
    generation: generation.variables,
  },
  typescriptChallengeI2QuotientRemainder: {
    title: '四で割った商と余り',
    program: `let total = <13-19>;
const x = Math.floor(total / 4);
const y = total % 4;
total += y;
const t = new Turtle(x, y);
t.前に進む();
t.前に進む();
t.左を向く();
t.前に進む();
t.前に進む();`,
    generation: generation.variables,
  },
  typescriptChallengeI2LateChange: {
    title: '出発後に変わった変数',
    program: `let x = <3-7>;
let y = <2-5>;
const t = new Turtle(x, y);
x -= 3;
y = x;
t.左を向く();
t.前に進む();
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.variables,
  },
  typescriptChallengeI2TwoBranches: {
    title: '分かれた計算が出会う',
    program: `const base = <2-7>;
const left = base * 2;
const right = base + 2;
const x = left - right;
const y = right - x;
const t = new Turtle(x, y);
t.右を向く();
t.前に進む();
t.左を向く();
t.後に戻る();`,
    generation: generation.variables,
  },
  typescriptChallengeI2HeightFirst: {
    title: '高さを先に決め直す',
    program: `let x = <1-5>;
let y = 5;
y = x + 2;
x = y - 3;
const t = new Turtle(x, y);
t.後に戻る();
t.右を向く();
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.variables,
  },
  typescriptChallengeI2MultiplyOrder: {
    title: '割ってから掛ける、掛けてから割る',
    program: `const n = <3-9>;
let x = Math.floor(n / 3);
x *= 2;
const y = Math.floor(n * 2 / 3);
const t = new Turtle(x, y);
t.左を向く();
t.前に進む();
t.左を向く();
t.前に進む();
t.前に進む();`,
    generation: generation.variables,
  },
  typescriptChallengeI2ChainedUpdate: {
    title: '増えた値で減らす',
    program: `let x = <5-8>;
let y = <0-3>;
y += 3;
x -= y;
y -= 2;
const t = new Turtle(x, y);
t.右を向く();
t.前に進む();
t.前に進む();
t.左を向く();`,
    generation: generation.variables,
  },
  typescriptChallengeI2SavedMiddle: {
    title: '途中で保存した値',
    program: `let value = <5-8>;
value -= 4;
const saved = value;
value += <1-4>;
const t = new Turtle(saved, value);
t.左を向く();
t.前に進む();
t.左を向く();
t.前に進む();
t.前に進む();`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
