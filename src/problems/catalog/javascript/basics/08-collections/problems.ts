const calls = [{ selector: 'call' }] as const;
const keys = [{ selector: 'literal' }] as const;
const sizes = [{ selector: 'member' }] as const;
const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const assignments = [{ selector: 'assignmentOperator' }] as const;

const keyChallenge = { fillInBlank: keys, bugFix: keys };
const setChallenge = { fillInBlank: sizes, bugFix: calls };

export const problems = {
  readMap: {
    title: '辞書を使おう',
    program: `const key = 'left';
const steps = new Map();
steps.set('left', 2);
steps.set('right', 4);
const x = steps.get(key);
const y = steps.get('right');
const 亀 = new Turtle(x, y);`,
  },
  editMap: {
    title: '辞書の内容を変更しよう',
    program: `const steps = new Map();
steps.set('left', 2);
steps.set('right', 3);
steps.set('left', 4);
steps.delete('right');
const 亀 = new Turtle(steps.get('left'), steps.size);`,
  },
  checkKey: {
    title: 'キーが存在するか確認しよう',
    program: `const 亀 = new Turtle();
const steps = new Map();
steps.set('forward', 2);
if (steps.has('forward')) {
  亀.前に進む();
}
if (steps.has('right')) {
  亀.右を向く();
}`,
  },
  visitKeys: {
    title: '辞書を順番に処理しよう',
    program: `const 亀 = new Turtle(1, 1);
const turns = new Map();
turns.set('park', 0);
turns.set('lake', 1);
for (const key of turns.keys()) {
  if (turns.get(key) === 1) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  countKeys: {
    title: 'キーごとに回数を数えよう',
    program: `const counts = new Map();
counts.set('x', 0);
counts.set('y', 0);
const keys = ['x', 'y', 'x'];
for (const key of keys) {
  const count = counts.get(key);
  counts.set(key, count + 1);
}
const 亀 = new Turtle(counts.get('x'), counts.get('y'));`,
  },
  useSet: {
    title: '集合を使おう',
    program: `const values = new Set();
values.add(1);
values.add(2);
values.add(2);
values.delete(1);
const 亀 = new Turtle(values.size, 1);
if (values.has(2)) {
  亀.前に進む();
}`,
  },
  readLength: {
    generation: { fillInBlank: calls },
    title: '辞書の値を使おう',
    program: `const steps = new Map();
steps.set('short', 1);
steps.set('long', 4);
const y = steps.get('long');
const 亀 = new Turtle(3, y);`,
  },
  updateMap: {
    generation: { fillInBlank: calls },
    title: '辞書の変化を追おう',
    program: `const steps = new Map();
steps.set('up', 3);
const 亀 = new Turtle(steps.size, steps.get('up'));`,
  },
  testKey: {
    generation: { fillInBlank: calls },
    title: '辞書と条件を追おう',
    program: `const steps = new Map();
steps.set('left', 0);
let x = 1;
if (steps.has('left') && steps.get('left') === 0) {
  x++;
}
const 亀 = new Turtle(x, steps.size);`,
  },
  totalLength: {
    generation: { fillInBlank: assignments },
    title: '辞書の値をまとめよう',
    program: `const steps = new Map();
steps.set('top', 1);
steps.set('bottom', 1);
let total = 0;
for (const key of steps.keys()) {
  total += steps.get(key);
}
const 亀 = new Turtle(2, 1);
for (let i = 0; i < total; i++) {
  亀.前に進む();
}`,
  },
  buildSet: {
    generation: { fillInBlank: calls },
    title: '集合の変化を追おう',
    program: `const values = new Set();
values.add(3);
const 亀 = new Turtle(values.size, 4);`,
  },
  selectLength: {
    generation: { bugFix: keys },
    title: '辞書の値を使おう',
    program: `const steps = new Map();
steps.set('top', 4);
steps.set('bottom', 2);
const distance = steps.get('bottom');
const 亀 = new Turtle(3, 5);
for (let i = 0; i < distance; i++) {
  亀.後に戻る();
}`,
  },
  deleteKey: {
    generation: { bugFix: keys },
    title: '辞書の変化を追おう',
    program: `const steps = new Map();
steps.set('left', 2);
steps.set('right', 4);
steps.delete('left');
const 亀 = new Turtle(steps.size, 2);
if (steps.has('right')) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  chooseKey: {
    generation: { bugFix: keys },
    title: '辞書と条件を追おう',
    program: `const steps = new Map();
steps.set('up', 2);
steps.set('down', 1);
steps.delete('down');
const 亀 = new Turtle(3, 1);
if (steps.has('up')) {
  for (let i = 0; i < steps.get('up'); i++) {
    亀.前に進む();
  }
}`,
  },
  sumDistances: {
    generation: { bugFix: arithmetic },
    title: '辞書の値をまとめよう',
    program: `const steps = new Map();
steps.set('up', 2);
steps.set('right', 1);
let total = 0;
for (const key of steps.keys()) {
  total = total + steps.get(key);
}
const 亀 = new Turtle(total, steps.size);`,
  },
  editSet: {
    generation: { bugFix: calls },
    title: '集合の変化を追おう',
    program: `const values = new Set();
values.add(1);
values.add(3);
values.delete(1);
const 亀 = new Turtle(2, values.size);`,
  },
  lookupDistance: {
    generation: { fillInBlank: calls, bugFix: keys },
    title: 'キーと値を追おう',
    program: `const steps = new Map();
steps.set('up', 3);
steps.set('right', 1);
const 亀 = new Turtle(steps.get('right'), steps.get('up'));`,
  },
  changeLength: {
    generation: keyChallenge,
    title: '辞書の更新を追おう',
    program: `const steps = new Map();
steps.set('top', 1);
steps.set('bottom', 3);
steps.set('top', 4);
const 亀 = new Turtle(steps.size, 1);
for (let i = 0; i < steps.get('top'); i++) {
  亀.前に進む();
}`,
  },
  setSize: {
    generation: setChallenge,
    title: '集合の要素を追おう',
    program: `const values = new Set();
values.add(2);
values.add(4);
const 亀 = new Turtle(1, values.size);`,
  },
  removeKey: {
    generation: keyChallenge,
    title: '辞書の操作を組み合わせよう',
    program: `const steps = new Map();
steps.set('up', 2);
steps.set('down', 1);
steps.delete('up');
const 亀 = new Turtle(steps.size, 3);
if (steps.has('down')) {
  亀.後に戻る();
} else {
  亀.前に進む();
}`,
  },
  findKey: {
    generation: keyChallenge,
    title: '辞書を使って判断しよう',
    program: `const turns = new Map();
turns.set('left', 1);
turns.set('right', 2);
const 亀 = new Turtle(3, 2);
if (turns.get('left') === 1) {
  亀.左を向く();
} else {
  亀.右を向く();
}
亀.前に進む();`,
  },
  sumLengths: {
    generation: { fillInBlank: calls, bugFix: arithmetic },
    title: '辞書を使って計算しよう',
    program: `const steps = new Map();
steps.set('top', 4);
steps.set('bottom', 2);
let total = 0;
for (const key of steps.keys()) {
  total = total + steps.get(key);
}
const 亀 = new Turtle(steps.size, total);`,
  },
  uniqueSteps: {
    generation: { fillInBlank: sizes, bugFix: keys },
    title: '集合と条件を組み合わせよう',
    program: `const visited = new Set();
visited.add('left');
visited.add('right');
visited.add('left');
visited.delete('right');
const 亀 = new Turtle(visited.size, 1);
if (visited.has('left')) {
  亀.前に進む();
}`,
  },
  combineMaps: {
    generation: keyChallenge,
    title: '二つの辞書を使おう',
    program: `const start = new Map();
start.set('left', 1);
start.set('bottom', 3);
const steps = new Map();
steps.set('right', 2);
steps.set('up', 1);
const y = start.get('bottom') + steps.get('up');
const 亀 = new Turtle(start.get('left'), y);
亀.右を向く();
for (let i = 0; i < steps.get('right'); i++) {
  亀.前に進む();
}`,
  },
  countMoves: {
    generation: { fillInBlank: arithmetic, bugFix: keys },
    title: '動きの回数をまとめよう',
    program: `const moves = ['up', 'right', 'right'];
const counts = new Map();
counts.set('up', 0);
counts.set('right', 0);
for (const move of moves) {
  const count = counts.get(move);
  counts.set(move, count + 1);
}
const 亀 = new Turtle(counts.get('right'), 1);
if (counts.get('up') > 0) {
  亀.前に進む();
}`,
  },
  selectedKeys: {
    generation: { fillInBlank: assignments, bugFix: arithmetic },
    title: '辞書と集合を組み合わせよう',
    program: `const steps = new Map();
steps.set('left', 1);
steps.set('right', 3);
const selected = new Set();
selected.add('right');
let total = 0;
for (const key of steps.keys()) {
  if (selected.has(key)) {
    total += steps.get(key);
  }
}
const y = steps.size + selected.size;
const 亀 = new Turtle(total, y);`,
  },
} as const;
