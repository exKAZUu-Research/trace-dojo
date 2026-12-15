const calls = [{ selector: 'call' }] as const;
const keys = [{ selector: 'literal' }] as const;
const sizes = [{ selector: 'member' }] as const;
const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const assignments = [{ selector: 'assignmentOperator' }] as const;

const mapChallenge = { fillInBlank: calls, bugFix: keys };
const setChallenge = { fillInBlank: sizes, bugFix: calls };

export const problems = {
  readMap: {
    title: '辞書を使おう',
    program: `const key = 'left';
const lengths = new Map();
lengths.set('left', 2);
lengths.set('right', 4);
const x = lengths.get(key);
const y = lengths.get('right');
const 亀 = new Turtle(x, y);`,
  },
  editMap: {
    title: '辞書の内容を変更しよう',
    program: `const lengths = new Map();
lengths.set('left', 2);
lengths.set('right', 3);
lengths.set('left', 4);
lengths.delete('right');
const 亀 = new Turtle(lengths.get('left'), lengths.size);`,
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
    program: `const lengths = new Map();
lengths.set('left', 2);
lengths.set('right', 3);
let total = 0;
for (const key of lengths.keys()) {
  total += lengths.get(key);
}
const 亀 = new Turtle(total, lengths.size);`,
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
    program: `const lengths = new Map();
lengths.set('short', 1);
lengths.set('long', 4);
const y = lengths.get('long');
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
    program: `const lengths = new Map();
lengths.set('left', 0);
let x = 1;
if (lengths.has('left') && lengths.get('left') === 0) {
  x++;
}
const 亀 = new Turtle(x, lengths.size);`,
  },
  totalLength: {
    generation: { fillInBlank: assignments },
    title: '辞書の値をまとめよう',
    program: `const lengths = new Map();
lengths.set('top', 3);
lengths.set('bottom', 1);
let total = 0;
for (const key of lengths.keys()) {
  total += lengths.get(key);
}
const 亀 = new Turtle(2, total);`,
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
    program: `const lengths = new Map();
lengths.set('top', 5);
lengths.set('bottom', 2);
const x = lengths.get('bottom');
const 亀 = new Turtle(x, 3);`,
  },
  deleteKey: {
    generation: { bugFix: keys },
    title: '辞書の変化を追おう',
    program: `const lengths = new Map();
lengths.set('left', 2);
lengths.set('right', 4);
lengths.delete('left');
const 亀 = new Turtle(lengths.size, 2);
if (lengths.has('right')) {
  亀.右を向く();
}`,
  },
  chooseKey: {
    generation: { bugFix: keys },
    title: '辞書と条件を追おう',
    program: `const steps = new Map();
steps.set('up', 2);
steps.set('down', 1);
steps.delete('down');
let y = 1;
if (steps.has('up')) {
  y += steps.get('up');
}
const 亀 = new Turtle(3, y);`,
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
    generation: mapChallenge,
    title: 'キーと値を追おう',
    program: `const steps = new Map();
steps.set('up', 3);
steps.set('right', 1);
const 亀 = new Turtle(steps.get('right'), steps.get('up'));`,
  },
  changeLength: {
    generation: { fillInBlank: keys, bugFix: keys },
    title: '辞書の更新を追おう',
    program: `const lengths = new Map();
lengths.set('top', 1);
lengths.set('bottom', 3);
lengths.set('top', 4);
const 亀 = new Turtle(lengths.get('top'), lengths.size);`,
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
    generation: mapChallenge,
    title: '辞書の操作を組み合わせよう',
    program: `const steps = new Map();
steps.set('up', 2);
steps.set('down', 1);
steps.delete('up');
let y = 1;
if (steps.has('down')) {
  y++;
}
const 亀 = new Turtle(steps.size, y);`,
  },
  findKey: {
    generation: mapChallenge,
    title: '辞書を使って判断しよう',
    program: `const turns = new Map();
turns.set('left', 2);
let x = 3;
if (turns.has('right')) {
  x++;
} else {
  x -= turns.get('left');
}
const 亀 = new Turtle(x, turns.size);`,
  },
  sumLengths: {
    generation: { fillInBlank: calls, bugFix: arithmetic },
    title: '辞書を使って計算しよう',
    program: `const lengths = new Map();
lengths.set('top', 4);
lengths.set('bottom', 2);
let total = 0;
for (const key of lengths.keys()) {
  total = total + lengths.get(key);
}
const 亀 = new Turtle(lengths.size, total);`,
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
    generation: { fillInBlank: keys, bugFix: keys },
    title: '二つの辞書を使おう',
    program: `const start = new Map();
start.set('left', 1);
start.set('bottom', 3);
const steps = new Map();
steps.set('right', 2);
steps.set('up', 1);
const x = start.get('left') + steps.get('right');
const y = start.get('bottom') + steps.get('up');
const 亀 = new Turtle(x, y);`,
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
const 亀 = new Turtle(counts.get('right'), counts.get('up'));`,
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
