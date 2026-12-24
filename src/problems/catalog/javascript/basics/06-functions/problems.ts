const calls = [{ selector: 'call' }] as const;
const argumentPairs = [{ selector: 'call', context: 'argumentList' }] as const;
const returns = [{ selector: 'return' }] as const;
const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const logical = [{ selector: 'logicalOperator' }] as const;
const branchComparisons = [{ selector: 'comparisonOperator', context: 'branchCondition' }] as const;
const assignments = [{ selector: 'assignmentOperator' }] as const;

const callChallenge = { fillInBlank: calls, bugFix: calls };
const resultChallenge = { fillInBlank: returns, bugFix: returns };

export const problems = {
  drawCorner: {
    title: '関数を使おう',
    program: `const 亀 = new Turtle();
function drawCorner() {
  亀.前に進む();
  亀.右を向く();
}
drawCorner();
亀.前に進む();`,
  },
  moveSteps: {
    title: '関数に値を渡そう（1）',
    program: `const 亀 = new Turtle();
function move(steps) {
  for (let i = 0; i < steps; i++) {
    亀.前に進む();
  }
}
move(2);`,
  },
  moveBetween: {
    title: '関数に値を渡そう（2）',
    program: `const 亀 = new Turtle();
function moveBetween(start, end) {
  for (let i = start; i < end; i++) {
    亀.前に進む();
  }
}
moveBetween(1, 4);`,
  },
  returnNumber: {
    title: '関数の戻り値を使おう',
    program: `function double(value) {
  const result = value * 2;
  return result;
}
const x = double(2);
const 亀 = new Turtle(x, 1);`,
  },
  localValue: {
    title: '関数内の変数を使おう',
    program: `const x = 2;
function next(start) {
  let x = start;
  x++;
  return x;
}
const y = next(x);
const 亀 = new Turtle(x, y);`,
  },
  nestedCalls: {
    title: '関数から関数を呼び出そう',
    program: `function double(value) {
  const result = value * 2;
  return result;
}
function endpoint(start, step) {
  const distance = double(step);
  return start + distance;
}
const end = endpoint(1, 2);
const 亀 = new Turtle(1, 2);
亀.右を向く();
for (let x = 1; x < end; x++) {
  亀.前に進む();
}`,
  },
  checkEven: {
    title: '短絡評価と関数の呼び出しを追おう',
    program: `const 亀 = new Turtle(2, 2);
function isEven(value) {
  const remainder = value % 2;
  return remainder === 0;
}
for (let i = 0; i < 3; i++) {
  if (i > 0 && isEven(i)) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  followCorner: {
    generation: { fillInBlank: calls },
    title: '関数の処理を追おう',
    program: `const 亀 = new Turtle(2, 2);
function drawCorner() {
  亀.左を向く();
  亀.前に進む();
}
drawCorner();
drawCorner();`,
  },
  passLengths: {
    generation: { fillInBlank: argumentPairs },
    title: '引数と動きを追おう',
    program: `const 亀 = new Turtle(3, 1);
function moveAndTurn(steps, turnAt) {
  for (let i = 1; i <= steps; i++) {
    if (i === turnAt) {
      亀.右を向く();
    }
    亀.前に進む();
  }
}
moveAndTurn(3, 2);`,
  },
  useResult: {
    generation: { fillInBlank: returns },
    title: '関数の結果を使おう',
    program: `function distance(start, end) {
  const steps = end - start;
  return steps;
}
const steps = distance(1, 4);
const 亀 = new Turtle(2, 1);
for (let i = 0; i < steps; i++) {
  亀.前に進む();
}`,
  },
  localDistance: {
    generation: { fillInBlank: arithmetic },
    title: '関数内の計算を追おう',
    program: `const step = 2;
function advance(start) {
  const end = start + step;
  return end;
}
const corner = advance(1);
const 亀 = new Turtle();
for (let i = 0; i < 4; i++) {
  if (i === corner) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  checkSteps: {
    generation: { fillInBlank: logical },
    title: '条件と関数の呼び出しを追おう',
    program: `const 亀 = new Turtle(1, 1);
function isLong(distance) {
  const minimum = 3;
  return distance >= minimum;
}
const steps = 3;
if (steps === 1 || isLong(steps)) {
  亀.右を向く();
}
for (let i = 0; i < steps; i++) {
  亀.前に進む();
}`,
  },
  passSteps: {
    generation: { bugFix: calls },
    title: '引数と計算の結果を追おう',
    program: `function advanceTwice(start, step) {
  const end = start + step * 2;
  return end;
}
const x = advanceTwice(2, 1);
const 亀 = new Turtle(x, 3);`,
  },
  returnDistance: {
    generation: { bugFix: returns },
    title: '関数の結果を使おう',
    program: `function remaining(total, used) {
  const left = total - used;
  return left;
}
const steps = remaining(4, 1);
const 亀 = new Turtle(3, 5);
for (let i = 0; i < steps; i++) {
  亀.後に戻る();
}`,
  },
  localOffset: {
    generation: { bugFix: arithmetic },
    title: '関数内の変数を追おう',
    program: `const step = 3;
function shorten(length) {
  const step = length - 1;
  return step;
}
const x = shorten(step);
const 亀 = new Turtle(x, step);`,
  },
  checkRange: {
    generation: { bugFix: logical },
    title: '条件と関数の呼び出しを追おう',
    program: `const 亀 = new Turtle();
function isOdd(value) {
  const remainder = value % 2;
  return remainder === 1;
}
const steps = 2;
if (steps > 0 && isOdd(steps)) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  returnPosition: {
    generation: { bugFix: returns },
    title: '関数の呼び出しと結果を追おう',
    program: `function next(value) {
  const result = value + 1;
  return result;
}
function advance(start) {
  const middle = next(start);
  const end = next(middle);
  return end;
}
const corner = advance(0);
const 亀 = new Turtle(1, 1);
for (let i = 0; i < 3; i++) {
  if (i === corner) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  drawSegment: {
    generation: callChallenge,
    title: '関数の動きを追おう',
    program: `const 亀 = new Turtle(2, 2);
function drawSegment() {
  亀.前に進む();
  亀.右を向く();
}
drawSegment();
drawSegment();`,
  },
  repeatOffset: {
    generation: callChallenge,
    title: '引数の使い方を追おう',
    program: `function total(single, pairs) {
  const count = single + pairs * 2;
  return count;
}
const y = total(1, 2);
const 亀 = new Turtle(3, y);`,
  },
  localStep: {
    generation: resultChallenge,
    title: '関数内の値を追おう',
    program: `function previous(value) {
  let result = value;
  result--;
  return result;
}
const steps = previous(3);
const 亀 = new Turtle(2, 1);
for (let i = 0; i < steps; i++) {
  亀.前に進む();
}`,
  },
  drawSides: {
    generation: { fillInBlank: argumentPairs, bugFix: argumentPairs },
    title: '引数と繰り返しを追おう',
    program: `const 亀 = new Turtle();
function drawSides(height, width) {
  for (let i = 0; i < height; i++) {
    亀.前に進む();
  }
  亀.右を向く();
  for (let i = 0; i < width; i++) {
    亀.前に進む();
  }
}
drawSides(1, 2);`,
  },
  chooseAmount: {
    generation: { fillInBlank: branchComparisons, bugFix: branchComparisons },
    title: '関数内の条件を追おう',
    program: `function bonus(value) {
  let result = value;
  if (value >= 2) {
    result++;
  }
  return result;
}
const steps = bonus(2);
const 亀 = new Turtle(1, 1);
亀.右を向く();
for (let i = 0; i < steps; i++) {
  亀.前に進む();
}`,
  },
  skipCheck: {
    generation: { fillInBlank: logical, bugFix: logical },
    title: '関数を呼ぶ条件を考えよう',
    program: `const 亀 = new Turtle(3, 2);
function isOdd(value) {
  const remainder = value % 2;
  return remainder === 1;
}
for (let i = 1; i <= 3; i++) {
  if (i === 1 || isOdd(i)) {
    亀.左を向く();
  }
  亀.前に進む();
}`,
  },
  outerValue: {
    generation: { fillInBlank: assignments, bugFix: returns },
    title: '関数の内外の値を追おう',
    program: `const x = 3;
function adjust(start) {
  let x = start;
  x -= 2;
  return x;
}
const turnAt = adjust(x);
const 亀 = new Turtle(x, 2);
for (let i = 0; i < 3; i++) {
  if (i === turnAt) {
    亀.左を向く();
  }
  亀.前に進む();
}`,
  },
  chainCalls: {
    generation: resultChallenge,
    title: '関数を順番に呼び出そう',
    program: `function double(value) {
  const result = value * 2;
  return result;
}
function span(count) {
  const width = double(count) + 1;
  return width;
}
function endpoint(start, count) {
  const distance = span(count);
  return start + distance;
}
const end = endpoint(1, 1);
const 亀 = new Turtle(2, 1);
for (let y = 1; y < end; y++) {
  亀.前に進む();
}`,
  },
  combineResults: {
    generation: { fillInBlank: arithmetic, bugFix: returns },
    title: '二つの計算を組み合わせよう',
    program: `function half(value) {
  const result = value / 2;
  return result;
}
function combine(a, b) {
  const total = a + b;
  return half(total);
}
const x = combine(2, 4);
const y = half(4);
const 亀 = new Turtle(x, y);`,
  },
  adjustPosition: {
    generation: { fillInBlank: calls, bugFix: returns },
    title: '引数と結果の変化を追おう',
    program: `function shift(start, step) {
  const end = start + step * 2;
  return end;
}
function lastIndex(start, step) {
  const index = shift(start, step) - 1;
  return index;
}
const x = lastIndex(1, 2);
const y = lastIndex(2, 1);
const 亀 = new Turtle(x, y);`,
  },
} as const;
