const indices = [{ selector: 'array' }] as const;
const lengths = [{ selector: 'member' }] as const;
const calls = [{ selector: 'call' }] as const;
const comparisons = [{ selector: 'comparisonOperator', context: 'branchCondition' }] as const;
const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const assignments = [{ selector: 'assignmentOperator' }] as const;

const indexChallenge = { fillInBlank: indices, bugFix: indices };
const searchChallenge = { fillInBlank: comparisons, bugFix: comparisons };

export const problems = {
  readArray: {
    title: '配列を使おう',
    program: `const values = [2, 5, 1];
const x = values[1];
const y = values.length;
const 亀 = new Turtle(x, y);`,
  },
  editArray: {
    title: '配列の要素を変更しよう',
    program: `const values = [2, 4];
values[0] = 3;
values.pop();
values.push(1);
const 亀 = new Turtle(values[0], values[1]);`,
  },
  visitElements: {
    title: '配列を順番に処理しよう',
    program: `const 亀 = new Turtle(2, 2);
const turns = [0, 1, 0];
for (let i = 0; i < turns.length; i++) {
  if (turns[i] === 1) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  findValue: {
    title: '配列から値を探そう',
    program: `const values = [4, 1, 3, 2];
const target = 3;
const 亀 = new Turtle(2, 1);
for (let i = 0; i < values.length; i++) {
  if (values[i] === target) {
    亀.右を向く();
    break;
  }
  亀.前に進む();
}`,
  },
  sumValues: {
    title: '配列の値を集計しよう',
    program: `const values = [2, 1, 3];
let total = 0;
let count = 0;
for (let i = 0; i < values.length; i++) {
  total += values[i];
  if (values[i] >= 2) {
    count++;
  }
}
const 亀 = new Turtle(total, count);`,
  },
  readGrid: {
    title: '二次元配列を使おう',
    program: `const grid = [[1, 3], [4, 2]];
grid[0][1] = 2;
let total = 0;
for (let j = 0; j < grid[0].length; j++) {
  total += grid[0][j];
}
const 亀 = new Turtle(grid[1][0], total);`,
  },
  readRows: {
    title: 'ジャグ配列を使おう',
    program: `const rows = [[1], [2, 1]];
const 亀 = new Turtle(1, 1);
for (let i = 0; i < rows.length; i++) {
  for (let j = 0; j < rows[i].length; j++) {
    if (rows[i][j] === 2) {
      亀.右を向く();
    }
    亀.前に進む();
  }
}`,
  },
  readElement: {
    generation: { fillInBlank: indices },
    title: '配列の値を使おう',
    program: `const values = [1, 3, 5];
const steps = values[1];
const 亀 = new Turtle(2, 1);
for (let i = 0; i < steps; i++) {
  亀.前に進む();
}`,
  },
  appendValue: {
    generation: { fillInBlank: calls },
    title: '配列の変化を追おう',
    program: `const values = [4, 1];
values.push(3);
const 亀 = new Turtle(values[2], values.length);`,
  },
  visitAll: {
    generation: { fillInBlank: lengths },
    title: '配列の処理を追おう',
    program: `const 亀 = new Turtle(2, 2);
const steps = [1, 0, 1];
for (let i = 0; i < steps.length; i++) {
  if (steps[i] === 1) {
    亀.前に進む();
  } else {
    亀.左を向く();
  }
}`,
  },
  findMatch: {
    generation: { fillInBlank: comparisons },
    title: '配列の探索を追おう',
    program: `const values = [3, 5, 2, 4];
const target = 5;
const 亀 = new Turtle(2, 1);
for (let i = 0; i < values.length; i++) {
  if (values[i] === target) {
    亀.右を向く();
    break;
  }
  亀.前に進む();
}`,
  },
  sumElements: {
    generation: { fillInBlank: assignments },
    title: '配列の値をまとめよう',
    program: `const steps = [1, 2, 2];
let total = 0;
for (let i = 0; i < steps.length; i++) {
  total += steps[i];
}
const 亀 = new Turtle(steps.length, total);`,
  },
  pickElement: {
    generation: { bugFix: indices },
    title: '配列の値を使おう',
    program: `const values = [4, 1, 3];
const corner = values[1];
const 亀 = new Turtle(1, 1);
for (let i = 0; i < 4; i++) {
  if (i === corner) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  setElement: {
    generation: { bugFix: indices },
    title: '配列の変化を追おう',
    program: `const values = [1, 2, 3];
values[0] = 5;
const 亀 = new Turtle(values[0], values[1]);`,
  },
  searchArray: {
    generation: { bugFix: comparisons },
    title: '配列の探索を追おう',
    program: `const values = [2, 3, 1, 5];
const limit = 3;
const 亀 = new Turtle(2, 1);
for (let i = 0; i < values.length; i++) {
  if (values[i] >= limit) {
    亀.左を向く();
    break;
  }
  亀.前に進む();
}`,
  },
  combineElements: {
    generation: { bugFix: arithmetic },
    title: '配列の値をまとめよう',
    program: `const values = [2, 1, 3];
let total = 0;
for (let i = 0; i < values.length; i++) {
  total = total + values[i];
}
const 亀 = new Turtle(total, values.length);`,
  },
  pickCell: {
    generation: { bugFix: indices },
    title: '二次元配列の値を使おう',
    program: `const grid = [[4, 1], [2, 5]];
const steps = grid[0][1];
const 亀 = new Turtle(grid[1][0], 1);
for (let i = 0; i < steps; i++) {
  亀.前に進む();
}`,
  },
  pickCoordinates: {
    generation: indexChallenge,
    title: '配列と亀の位置を追おう',
    program: `const values = [1, 5, 2];
const 亀 = new Turtle(values[2], values[0]);`,
  },
  useCount: {
    generation: { fillInBlank: lengths, bugFix: arithmetic },
    title: '要素数を使って計算しよう',
    program: `const values = [3, 5, 1, 2];
const x = values.length - 1;
const 亀 = new Turtle(x, values[0]);`,
  },
  replaceValue: {
    generation: indexChallenge,
    title: '要素の変更を追おう',
    program: `const values = [3, 5, 2];
values[1] = 4;
const 亀 = new Turtle(values[2], 1);
for (let i = 0; i < values[1]; i++) {
  亀.前に進む();
}`,
  },
  removeLast: {
    generation: { fillInBlank: calls, bugFix: arithmetic },
    title: '配列の操作を組み合わせよう',
    program: `const values = [2, 1, 4];
values.pop();
const x = values[0] + values[1];
const 亀 = new Turtle(x, values.length);`,
  },
  findLimit: {
    generation: searchChallenge,
    title: '条件に合う値を探そう',
    program: `const values = [1, 3, 5];
const 亀 = new Turtle(2, 2);
for (let i = 0; i < values.length; i++) {
  if (values[i] >= 3) {
    亀.左を向く();
    break;
  }
  亀.前に進む();
}
亀.前に進む();`,
  },
  sumSelected: {
    generation: { fillInBlank: assignments, bugFix: arithmetic },
    title: '条件に合う値を集計しよう',
    program: `const values = [3, 1, 2];
let total = 0;
let count = 0;
for (let i = 0; i < values.length; i++) {
  if (values[i] >= 2) {
    total += values[i];
    count = count + 1;
  }
}
const 亀 = new Turtle(total, count);`,
  },
  tableValues: {
    generation: indexChallenge,
    title: '二次元配列の変化を追おう',
    program: `const grid = [[2, 4], [1, 3]];
grid[1][0] = grid[0][1];
const 亀 = new Turtle(1, 1);
for (let i = 0; i < grid[0][0]; i++) {
  亀.前に進む();
}
if (grid[1][0] > 3) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  pairedArrays: {
    generation: { fillInBlank: lengths, bugFix: arithmetic },
    title: '二つの配列を順に処理しよう',
    program: `const xs = [1, 3];
const ys = [2, 1];
let x = 0;
let y = 0;
for (let i = 0; i < xs.length; i++) {
  x = x + xs[i];
  y = y + ys[i];
}
const 亀 = new Turtle(x, y);`,
  },
  jaggedTotal: {
    generation: { fillInBlank: lengths, bugFix: arithmetic },
    title: 'ジャグ配列の集計を追おう',
    program: `const rows = [[2, 1], [3]];
let total = 0;
for (let i = 0; i < rows.length; i++) {
  for (let j = 0; j < rows[i].length; j++) {
    total = total + rows[i][j];
  }
}
const 亀 = new Turtle(rows.length, total);`,
  },
  sumUntil: {
    generation: searchChallenge,
    title: '探索と集計を組み合わせよう',
    program: `const values = [2, 1, 3, 4];
const 亀 = new Turtle(1, 1);
let total = 0;
for (let i = 0; i < values.length; i++) {
  if (values[i] >= 3) {
    break;
  }
  total += values[i];
  亀.前に進む();
}
if (total >= 3) {
  亀.右を向く();
}`,
  },
} as const;
