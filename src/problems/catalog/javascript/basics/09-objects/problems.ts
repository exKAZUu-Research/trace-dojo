const fields = [{ selector: 'member' }] as const;
const assignments = [{ selector: 'assignment' }] as const;
const calls = [{ selector: 'call' }] as const;
const updates = [{ selector: 'assignmentOperator' }] as const;

const fieldChallenge = { fillInBlank: fields, bugFix: fields };
const assignmentChallenge = { fillInBlank: assignments, bugFix: assignments };
const callChallenge = { fillInBlank: calls, bugFix: calls };

export const problems = {
  readPoint: {
    title: 'オブジェクトを使おう',
    program: `const point = { x: 2, y: 4 };
const 亀 = new Turtle(point.x, point.y);`,
  },
  editPoint: {
    title: 'プロパティの値を変更しよう',
    program: `const point = { x: 1, y: 4 };
point.x = 3;
point.y -= 2;
const 亀 = new Turtle(point.x, point.y);`,
  },
  copyPoint: {
    title: 'オブジェクトをコピーしよう',
    program: `const point = { x: 2, y: 4 };
const next = { ...point };
next.x += 2;
const 亀 = new Turtle(point.x, next.x);`,
  },
  sharePoint: {
    title: 'オブジェクトを共有しよう',
    program: `const point = { x: 2, y: 4 };
const next = point;
next.x += 2;
const 亀 = new Turtle(point.x, next.x);`,
  },
  passPoint: {
    title: '関数にオブジェクトを渡そう',
    program: `function turn(turtle) {
  turtle.右を向く();
}
const 亀 = new Turtle(1, 2);
亀.前に進む();
turn(亀);
亀.前に進む();`,
  },
  readPosition: {
    generation: { fillInBlank: fields },
    title: 'オブジェクトの値を使おう',
    program: `const size = { width: 4, height: 2 };
const x = size.width;
const 亀 = new Turtle(x, 3);`,
  },
  updatePosition: {
    generation: { fillInBlank: fields },
    title: 'プロパティの変化を追おう',
    program: `const point = { x: 2, y: 1 };
point.y = 4;
const 亀 = new Turtle(point.x, point.y);`,
  },
  followFirst: {
    generation: { fillInBlank: assignments },
    title: '二つの変数を追おう（1）',
    program: `const start = { x: 3, y: 5 };
const end = { ...start };
end.y -= 2;
const 亀 = new Turtle(end.y, 0);
for (let i = 0; i < start.y; i++) {
  亀.前に進む();
}`,
  },
  followSecond: {
    generation: { fillInBlank: assignments },
    title: '二つの変数を追おう（2）',
    program: `const point = { x: 1, y: 2 };
const target = point;
target.x += 3;
const 亀 = new Turtle(0, point.y);
亀.右を向く();
for (let i = 0; i < point.x; i++) {
  亀.前に進む();
}`,
  },
  passPositions: {
    generation: { fillInBlank: calls },
    title: '関数と位置の変化を追おう',
    program: `function move(point, offset) {
  point.x += offset.x;
}
const left = { x: 1, y: 2 };
const right = { x: 3, y: 1 };
move(left, right);
const 亀 = new Turtle(left.x, right.x);`,
  },
  chooseField: {
    generation: { bugFix: fields },
    title: 'オブジェクトの値を使おう',
    program: `const lengths = { top: 3, bottom: 1 };
const y = lengths.bottom;
const 亀 = new Turtle(2, y);`,
  },
  setField: {
    generation: { bugFix: fields },
    title: 'プロパティの変化を追おう',
    program: `const point = { x: 1, y: 3 };
point.x = 5;
const 亀 = new Turtle(point.x, point.y);`,
  },
  changeFirst: {
    generation: { bugFix: assignments },
    title: '二つの変数を追おう（1）',
    program: `const point = { x: 2, y: 3 };
const target = point;
target.y += 2;
const 亀 = new Turtle(point.x, 0);
for (let i = 0; i < point.y; i++) {
  亀.前に進む();
}`,
  },
  changeSecond: {
    generation: { bugFix: assignments },
    title: '二つの変数を追おう（2）',
    program: `const start = { x: 4, y: 1 };
const end = { ...start };
start.x -= 2;
const 亀 = new Turtle(0, start.x);
亀.右を向く();
for (let i = 0; i < end.x; i++) {
  亀.前に進む();
}`,
  },
  passPoints: {
    generation: { bugFix: calls },
    title: '関数と位置の変化を追おう',
    program: `function align(first, second) {
  first.y = second.y;
}
const left = { x: 1, y: 2 };
const right = { x: 4, y: 5 };
align(right, left);
const 亀 = new Turtle(right.x, right.y);`,
  },
  readSize: {
    generation: fieldChallenge,
    title: '大きさと位置を追おう',
    program: `const size = { width: 2, height: 5 };
const 亀 = new Turtle(size.width, size.height);`,
  },
  shiftPoint: {
    generation: { fillInBlank: updates, bugFix: fields },
    title: '位置の変化を追おう',
    program: `const point = { x: 1, y: 4 };
point.x += 2;
const 亀 = new Turtle(point.x, point.y);`,
  },
  changePosition: {
    generation: assignmentChallenge,
    title: '変数と位置を追おう',
    program: `const first = { x: 2, y: 1 };
const second = { ...first };
second.y += 3;
const 亀 = new Turtle(second.y, 0);
for (let i = 0; i < first.y; i++) {
  亀.前に進む();
}`,
  },
  sharedStep: {
    generation: assignmentChallenge,
    title: '二つの変数の変化を追おう',
    program: `const start = { x: 2, y: 4 };
const next = start;
start.x++;
next.y--;
const 亀 = new Turtle(0, start.y);
亀.右を向く();
for (let i = 0; i < next.x; i++) {
  亀.前に進む();
}`,
  },
  movePair: {
    generation: callChallenge,
    title: '関数で位置を変更しよう',
    program: `function shift(point, offset) {
  point.x += offset.x;
  point.y += offset.y;
}
const first = { x: 2, y: 1 };
const second = { x: 3, y: 2 };
shift(second, first);
const 亀 = new Turtle(first.x, second.y);`,
  },
  beforeAndAfter: {
    generation: { fillInBlank: updates, bugFix: assignments },
    title: '更新前後の値を追おう',
    program: `const point = { x: 1, y: 3 };
const x = point.x;
const next = point;
point.x += 2;
next.y += x;
const 亀 = new Turtle(0, point.y);
亀.右を向く();
for (let i = 0; i < next.x; i++) {
  亀.前に進む();
}`,
  },
  combinePoints: {
    generation: fieldChallenge,
    title: '二つの位置を使って計算しよう',
    program: `const start = { x: 1, y: 3 };
const offset = { x: 2, y: 1 };
start.x += offset.x;
start.y += offset.y;
const 亀 = new Turtle(start.x, start.y);`,
  },
  linkedPositions: {
    generation: assignmentChallenge,
    title: '三つの変数の変化を追おう',
    program: `const start = { x: 1, y: 1 };
const middle = start;
const end = { ...start };
middle.x += 2;
end.y += start.x;
const 亀 = new Turtle(start.y, 0);
for (let i = 0; i < end.y; i++) {
  亀.前に進む();
}`,
  },
  drawPositions: {
    generation: { fillInBlank: fields, bugFix: assignments },
    title: '二匹の亀の位置を追おう',
    program: `const point = { x: 2, y: 3 };
const next = { ...point };
next.x += 2;
const 亀1 = new Turtle(point.x, 1);
const 亀2 = new Turtle(next.x, next.y);
亀1.左を向く();
亀1.前に進む();
亀2.後に戻る();`,
  },
  moveTwice: {
    generation: callChallenge,
    title: '関数を続けて呼び出そう',
    program: `function advance(point, offset) {
  point.x += offset.x;
}
const first = { x: 1, y: 2 };
const second = { x: 2, y: 3 };
advance(first, second);
advance(second, first);
const 亀 = new Turtle(first.x, second.x);`,
  },
} as const;
