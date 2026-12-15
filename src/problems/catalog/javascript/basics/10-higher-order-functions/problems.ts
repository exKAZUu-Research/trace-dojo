const callbacks = [{ selector: 'variableReference' }] as const;
const returns = [{ selector: 'return' }] as const;
const arithmetic = [{ selector: 'arithmeticOperator' }] as const;

const callbackChallenge = { fillInBlank: callbacks, bugFix: callbacks };
const numberChallenge = { fillInBlank: arithmetic, bugFix: arithmetic };
const resultChallenge = { fillInBlank: returns, bugFix: returns };

export const problems = {
  functionValue: {
    title: '関数を変数に入れて呼び出そう',
    program: `function double(value) {
  const result = value * 2;
  return result;
}
const calculate = double;
const x = calculate(2);
const 亀 = new Turtle(x, 1);`,
  },
  applyTwice: {
    title: '関数を引数として渡そう',
    program: `function increase(value) {
  const result = value + 1;
  return result;
}
function applyTwice(fn, start) {
  const first = fn(start);
  const second = fn(first);
  return second;
}
const x = applyTwice(increase, 1);
const 亀 = new Turtle(x, 2);`,
  },
  arrowValue: {
    title: 'アロー関数を使おう',
    program: `function apply(fn, value) {
  const result = fn(value);
  return result;
}
const double = value => value * 2;
const y = apply(double, 3);
const 亀 = new Turtle(2, y);`,
  },
  mapValues: {
    title: 'mapで各要素を変換しよう',
    program: `const values = [1, 2];
const doubled = values.map((value) => {
  const result = value * 2;
  return result;
});
const 亀 = new Turtle(doubled[0], doubled[1]);`,
  },
  filterValues: {
    title: 'filterで条件に合う要素を選ぼう',
    program: `const values = [1, 3, 4];
const selected = values.filter((value) => {
  const isLarge = value > 2;
  return isLarge;
});
const 亀 = new Turtle(selected[0], selected.length);`,
  },
  reduceValues: {
    title: 'reduceで初期値から合計しよう',
    program: `const values = [1, 2];
const sum = values.reduce((total, value) => {
  const next = total + value;
  return next;
}, 2);
const 亀 = new Turtle(sum, 3);`,
  },
  copyFunction: {
    generation: { fillInBlank: callbacks },
    title: '関数を使って計算しよう（1）',
    program: `function decrease(value) {
  const result = value - 1;
  return result;
}
const calculate = decrease;
const y = calculate(4);
const 亀 = new Turtle(1, y);`,
  },
  passFunction: {
    generation: { fillInBlank: returns },
    title: '関数を使って計算しよう（2）',
    program: `function apply(fn, value) {
  const result = fn(value);
  return result;
}
const increase = value => value + 2;
const x = apply(increase, 2);
const 亀 = new Turtle(x, 3);`,
  },
  mapLengths: {
    generation: { fillInBlank: callbacks },
    title: '配列を変換しよう',
    program: `function size(word) {
  const count = word.length;
  return count;
}
const words = ['cat', 'horse'];
const sizes = words.map(size);
const 亀 = new Turtle(sizes[0], sizes[1]);`,
  },
  selectOdds: {
    generation: { fillInBlank: arithmetic },
    title: '配列から値を選ぼう',
    program: `const values = [2, 3, 5];
const selected = values.filter((value) => {
  const result = value % 2;
  return result === 1;
});
const 亀 = new Turtle(selected.length, selected[0]);`,
  },
  reduceTotal: {
    generation: { fillInBlank: arithmetic },
    title: '配列を使って計算しよう',
    program: `const steps = [1, 2];
const end = steps.reduce((position, step) => {
  const next = position - step;
  return next;
}, 5);
const 亀 = new Turtle(3, end);`,
  },
  applyStep: {
    generation: { bugFix: callbacks },
    title: '関数を使って計算しよう（1）',
    program: `function increase(value) {
  const result = value + 1;
  return result;
}
function decrease(value) {
  const result = value - 1;
  return result;
}
function apply(fn, start) {
  const result = fn(start);
  return result;
}
const x = apply(increase, 3);
const y = apply(decrease, 2);
const 亀 = new Turtle(x, y);`,
  },
  repeatChange: {
    generation: { bugFix: returns },
    title: '関数を使って計算しよう（2）',
    program: `function repeat(fn, start) {
  const first = fn(start);
  const second = fn(first);
  return second;
}
const double = value => value * 2;
const x = repeat(double, 1);
const 亀 = new Turtle(x, 2);`,
  },
  transformValues: {
    generation: { bugFix: callbacks },
    title: '配列を変換しよう',
    program: `function double(value) {
  const result = value * 2;
  return result;
}
function increase(value) {
  const result = value + 1;
  return result;
}
const values = [2, 3];
const positions = values.map(double);
const 亀 = new Turtle(positions[0], positions[1]);`,
  },
  selectRange: {
    generation: { bugFix: callbacks },
    title: '配列から値を選ぼう',
    program: `function isSmall(value) {
  const matches = value < 3;
  return matches;
}
function isLarge(value) {
  const matches = value > 3;
  return matches;
}
const values = [1, 2, 4];
const selected = values.filter(isSmall);
const 亀 = new Turtle(selected[0], selected.length);`,
  },
  reduceProduct: {
    generation: { bugFix: arithmetic },
    title: '配列を使って計算しよう',
    program: `const values = [2, 2];
const end = values.reduce((position, value) => {
  const next = position * value;
  return next;
}, 1);
const 亀 = new Turtle(end, 2);`,
  },
  changeStep: {
    generation: resultChallenge,
    title: '関数の結果を追おう（1）',
    program: `function apply(fn, value) {
  const result = fn(value);
  return result;
}
const decrease = value => value - 2;
const x = apply(decrease, 5);
const 亀 = new Turtle(x, 1);`,
  },
  pairOfCalls: {
    generation: callbackChallenge,
    title: '関数の結果を追おう（2）',
    program: `function double(value) {
  const result = value * 2;
  return result;
}
function halve(value) {
  const result = value / 2;
  return result;
}
function apply(fn, value) {
  const result = fn(value);
  return result;
}
const x = apply(halve, 2);
const y = apply(double, 2);
const 亀 = new Turtle(x, y);`,
  },
  arrowOffset: {
    generation: numberChallenge,
    title: '計算の流れを追おう',
    program: `function repeat(fn, start) {
  const first = fn(start);
  const second = fn(first);
  return second;
}
const change = value => value - 1;
const y = repeat(change, 4);
const 亀 = new Turtle(3, y);`,
  },
  mapNumbers: {
    generation: callbackChallenge,
    title: '要素ごとの計算を追おう',
    program: `function next(value) {
  const result = value + 1;
  return result;
}
function previous(value) {
  const result = value - 1;
  return result;
}
const values = [2, 5];
const positions = values.map(previous);
const 亀 = new Turtle(positions[1], positions[0]);`,
  },
  selectNumbers: {
    generation: callbackChallenge,
    title: '条件に合う値を追おう',
    program: `function isEven(value) {
  const remainder = value % 2;
  return remainder === 0;
}
function isOdd(value) {
  const remainder = value % 2;
  return remainder === 1;
}
const values = [1, 2, 3, 4];
const selected = values.filter(isEven);
const 亀 = new Turtle(selected[0], selected[1]);`,
  },
  reduceFromOne: {
    generation: numberChallenge,
    title: '配列と初期値を使おう',
    program: `const values = [2, 1, 2];
const end = values.reduce((position, value) => {
  const next = position + value;
  return next;
}, 1);
const 亀 = new Turtle(2, end);`,
  },
  chainCallbacks: {
    generation: resultChallenge,
    title: '二つの関数を組み合わせよう',
    program: `function combine(first, second, value) {
  const middle = first(value);
  const end = second(middle);
  return end;
}
const double = value => value * 2;
const increase = value => value + 1;
const x = combine(double, increase, 2);
const y = combine(increase, double, 2);
const 亀 = new Turtle(x, y);`,
  },
  selectThenMap: {
    generation: callbackChallenge,
    title: '選んだ値の変化を追おう',
    program: `function isLarge(value) {
  const matches = value >= 3;
  return matches;
}
function isSmall(value) {
  const matches = value < 3;
  return matches;
}
const values = [1, 3, 2, 4];
const selected = values.filter(isLarge);
const positions = selected.map(value => value + 1);
const 亀 = new Turtle(positions[0], positions[1]);`,
  },
  mapThenSum: {
    generation: numberChallenge,
    title: '変換した値を集計しよう',
    program: `const values = [1, 2];
const positions = values.map(value => value + 1);
const end = positions.reduce((current, value) => {
  const next = current + value;
  return next;
}, 1);
const 亀 = new Turtle(positions[0], end);`,
  },
  reduceSelected: {
    generation: numberChallenge,
    title: '条件と集計を組み合わせよう',
    program: `const values = [1, 3, 2, 4];
const selected = values.filter(value => value < 3);
const end = selected.reduce((position, value) => {
  const next = position + value;
  return next;
}, 2);
const 亀 = new Turtle(end, selected.length);`,
  },
};
