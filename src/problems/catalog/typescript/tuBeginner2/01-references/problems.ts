import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptMultiObject1: {
    title: '複数のオブジェクトを使おう(1)',
    program: `const t1 = new Turtle(<1-4>, 4);
const t2 = new Turtle(5, <0-3>);
t1.左を向く();
t1.前に進む();
t2.前に進む();
t2.左を向く();`,
  },
  typescriptMultiObject2: {
    title: '複数のオブジェクトを使おう(2)',
    program: `const t1 = new Turtle(<3-6>, 1);
t1.左を向く();
t1.前に進む();
const t2 = new Turtle(<1-3>, 4);
t2.後に戻る();
t2.右を向く();
t2.前に進む();`,
  },
  typescriptMultiObject3: {
    title: '複数のオブジェクトを使おう(3)',
    program: `const t1 = new Turtle(<0-3>, 1);
const t2 = new Turtle(<3-6>, 5);
const t3 = new Turtle(6, 2);
t1.右を向く();
t1.前に進む();
t1.前に進む();
t2.左を向く();
t2.前に進む();
t2.前に進む();
t3.左を向く();
t3.左を向く();
t3.後に戻る();`,
  },
  typescriptMultiObject4: {
    title: '複数のオブジェクトを使おう(4)',
    program: `const t1 = new Turtle(<1-4>, 0);
const t2 = new Turtle(<2-5>, 6);
t2.左を向く();
t2.左を向く();
for (let i = 0; i < 5; i++) {
  t1.前に進む();
  t2.前に進む();
  if (i % 2 === 0) {
    t1.右を向く();
    t2.右を向く();
  } else {
    t1.左を向く();
    t2.左を向く();
  }
}`,
  },
  typescriptMultiObject5: {
    title: '複数のオブジェクトを使おう(5)',
    program: `const t1 = new Turtle(4, 2);
const t2 = new Turtle(4, 4);
const t3 = new Turtle(<0-3>, 3);
const t4 = new Turtle(0, 4);
const t5 = new Turtle(6, 6);
while (t1.前に進めるか()) {
  while (t1.前に進めるか()) {
    t1.前に進む();
  }
  t1.左を向く();
}`,
  },
  typescriptMultiObject6: {
    title: '複数のオブジェクトを使おう(6)',
    program: `function N歩後に戻る(t: Turtle, n: number): void { // atomic
  for (let i = 0; i < n; i++) {
    t.後に戻る();
  }
}

const turtles: Turtle[] = [];
for (let i = 0; i < 3; i++) {
  turtles.push(new Turtle(<5-7> - i * 2, 6));
}
for (let i = 0; i < <2-4>; i++) {
  for (let j = 0; j < turtles.length; j++) {
    N歩後に戻る(turtles[j], j);
  }
}`,
  },
  typescriptGarbageCollection1: {
    title: 'ガベージコレクション(1)',
    program: `let t1 = new Turtle(<3-6>, 4);
t1.左を向く();
t1.前に進む();
const t2 = new Turtle(<0-3>, 1);
t2.前に進む();
// どの変数からも参照されなくなった亀は、盤面から消えることとする。
t1 = t2;
t1.前に進む();`,
  },
  typescriptGarbageCollection2: {
    title: 'ガベージコレクション(2)',
    program: `let t1 = new Turtle(<0-3>, 5);
let t2 = new Turtle(3, 3);
const t3 = new Turtle(<4-7>, 1);
t1.後に戻る();
t2.後に戻る();
t3.後に戻る();
// どの変数からも参照されなくなった亀は、盤面から消えることとする。
t1 = t3;
// どの変数からも参照されなくなった亀は、盤面から消えることとする。
t2 = t1;
t1.左を向く();
t2.前に進む();
t3.前に進む();`,
  },
  typescriptGarbageCollection3: {
    title: 'ガベージコレクション(3)',
    program: `function N回前に進む(t: Turtle, n: number): void { // atomic
  for (let i = 0; i < n; i++) {
    t.前に進む();
  }
}

function N回右を向く(t: Turtle, n: number): void { // atomic
  for (let i = 0; i < n; i++) {
    t.右を向く();
  }
}

function N回左を向く(t: Turtle, n: number): void { // atomic
  for (let i = 0; i < n; i++) {
    t.左を向く();
  }
}

const turtles: Turtle[] = [];
turtles[0] = new Turtle(<0-3>, 3);
turtles[1] = new Turtle(3, 4);
for (let i = 0; i < turtles.length; i++) {
  N回右を向く(turtles[i], i);
}
for (let i = 0; i < turtles.length; i++) {
  N回前に進む(turtles[i], 3);
}
// 配列から参照されなくなった亀は、盤面から消えることとする。
turtles[0] = new Turtle(4, <1-4>);
// 配列から参照されなくなった亀は、盤面から消えることとする。
turtles[1] = new Turtle(3, 2);
for (let i = 0; i < turtles.length; i++) {
  N回左を向く(turtles[i], i);
}
for (let i = 0; i < turtles.length; i++) {
  N回前に進む(turtles[i], 3);
}`,
  },
  typescriptGarbageCollection4: {
    title: 'ガベージコレクション(4)',
    program: `const turtles: (Turtle | null)[] = [];
for (let i = 0; i < 5; i++) {
  turtles.push(new Turtle(i + <0-3>, <0-3>));
}
for (let i = 0; i < 4; i++) {
  // null は、何も参照していないことを示す特別な値。
  // どこからも参照されなくなった亀は、盤面から消えることとする。
  turtles[i] = null;
  for (const t of turtles) {
    if (t !== null) {
      t.前に進む();
    }
  }
}`,
  },
  typescriptGarbageCollection5: {
    title: 'ガベージコレクション(5)',
    program: `function 線を描く(x: number, y: number, dir: number, len: number): void {
  const t = new Turtle(x, y);
  for (let i = 0; i < dir; i++) {
    t.右を向く();
  }
  for (let i = 0; i < len - 1; i++) {
    t.前に進む();
  }
  // 線を描く() が終わると変数 t はなくなり、亀も消えることとする。
}

線を描く(<0-3>, 1, 1, 5);
線を描く(<1-3>, 5, 2, 5);
const t = new Turtle(<2-5>, 3);`,
  },
  typescriptGarbageCollection6: {
    title: 'ガベージコレクション(6)',
    program: `function 正方形を描く(x: number, y: number, size: number): void {
  線を描く(x, y, 0, size);
  線を描く(x, y + size, 1, size);
  線を描く(x + size, y + size, 2, size);
  線を描く(x + size, y, 3, size);
}

function 線を描く(x: number, y: number, dir: number, len: number): void {
  const t = new Turtle(x, y);
  for (let i = 0; i < dir; i++) {
    t.右を向く();
  }
  for (let i = 0; i < len - 1; i++) {
    t.前に進む();
  }
  // 線を描く() が終わると変数 t はなくなり、亀も消えることとする。
}

正方形を描く(0, 0, <5-7>);
正方形を描く(<1-4>, <1-4>, 3);
const t = new Turtle(3, 3);`,
  },
  typescriptChallengeII1TwoNames: {
    title: '二つの名前で交互に操る',
    program: `const a = new Turtle(<3-5>, 4);
const b: Turtle = a;
const c = new Turtle(1, <4-6>);
b.後に戻る();
a.左を向く();
b.前に進む();
c.右を向く();
c.前に進む();
a.前に進む();
b.右を向く();
a.後に戻る();
c.後に戻る();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1ExchangeNames: {
    title: '名前を取り替えた後の進路',
    program: `let first = new Turtle(<1-3>, 4);
let second = new Turtle(5, <1-4>);
first.右を向く();
second.左を向く();
const saved: Turtle = first;
first = second;
second = saved;
first.前に進む();
second.前に進む();
first.左を向く();
second.右を向く();
first.前に進む();
second.前に進む();
first.右を向く();
second.後に戻る();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1PickedFromArray: {
    title: '配列から選んだ亀',
    program: `const a = new Turtle(<1-3>, 3);
const b = new Turtle(5, <2-5>);
const pair: Turtle[] = [a, b];
const selected: Turtle = pair[0];
selected.右を向く();
pair[0].前に進む();
pair[1].後に戻る();
selected.左を向く();
pair[0].前に進む();
b.左を向く();
b.前に進む();
a.後に戻る();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1OverwrittenSlot: {
    title: '上書きされた要素のその後',
    program: `const old = new Turtle(<5-7>, 4);
const replacement = new Turtle(2, <1-4>);
const slots: Turtle[] = [old, replacement];
const held: Turtle = slots[1];
slots[1] = old;
held.前に進む();
slots[1].左を向く();
slots[1].前に進む();
held.左を向く();
replacement.後に戻る();
old.左を向く();
slots[0].前に進む();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1SwitchActive: {
    title: '操る相手を途中で変える',
    program: `const first = new Turtle(<1-3>, 1);
const second = new Turtle(5, <4-6>);
let active: Turtle = second;
active.後に戻る();
active.左を向く();
active = first;
active.前に進む();
active.右を向く();
second.前に進む();
first.前に進む();
active.後に戻る();
second.右を向く();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1WaitForRoom: {
    title: '移動の可否を二度調べる',
    program: `const row = <1-5>;
const walker = new Turtle(1, row);
walker.右を向く();
const blocker = new Turtle(2, row);
if (walker.前に進めるか()) {
  walker.前に進む();
}
blocker.前に進む();
if (walker.前に進めるか()) {
  walker.前に進む();
}
walker.前に進む();
walker.左を向く();
walker.前に進む();
blocker.左を向く();
blocker.前に進む();
walker.右を向く();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1SameTurtleTwice: {
    title: '配列に二度入る亀',
    program: `const shared = new Turtle(<4-6>, 3);
const separate = new Turtle(1, <1-3>);
const turns: Turtle[] = [shared, separate, shared];
turns[0].左を向く();
turns[2].左を向く();
shared.前に進む();
turns[1].右を向く();
separate.前に進む();
turns[2].右を向く();
shared.前に進む();
separate.左を向く();
separate.前に進む();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1LendToFunction: {
    title: '関数に渡した二匹',
    program: `function draw(t: Turtle): void {
  t.後に戻る();
  t.左を向く();
  t.前に進む();
}

const a = new Turtle(<3-5>, 4);
const b = new Turtle(2, <1-3>);
draw(b);
a.右を向く();
draw(a);
b.前に進む();
a.左を向く();
b.右を向く();
b.前に進む();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1RememberFirst: {
    title: '最初の亀を覚えておく',
    program: `let current = new Turtle(<4-6>, 2);
const original: Turtle = current;
current.前に進む();
current = new Turtle(1, <3-5>);
current.右を向く();
current.前に進む();
original.左を向く();
original.前に進む();
current.左を向く();
current.後に戻る();
original.右を向く();
original.前に進む();`,
    generation: generation.arrays,
  },
  typescriptChallengeII1LocalRebind: {
    title: '関数の中だけの付け替え',
    program: `function shift(selected: Turtle, other: Turtle): void {
  selected.左を向く();
  selected = other;
  selected.右を向く();
  selected.前に進む();
}

const a = new Turtle(<4-6>, 4);
const b = new Turtle(1, <1-3>);
shift(a, b);
a.前に進む();
b.後に戻る();
a.左を向く();
a.前に進む();
b.左を向く();
b.前に進む();`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
