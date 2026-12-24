const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const lengths = [{ selector: 'member' }] as const;
const references = [{ selector: 'variableReference' }] as const;

const numberChallenge = { fillInBlank: arithmetic, bugFix: arithmetic };
const wordChallenge = { fillInBlank: lengths, bugFix: references };
const operandChallenge = { fillInBlank: references, bugFix: references };

export const problems = {
  decimal: {
    title: '小数を使おう',
    program: `const a = 1.5;
const b = 0.5;
const x = a + b;
const y = a - b;
const 亀 = new Turtle(x, y);`,
  },
  quotient: {
    title: '割り算の結果を使おう',
    program: `const half = 5 / 2;
const x = half + 0.5;
const y = half * 2;
const 亀 = new Turtle(x, y);`,
  },
  stringLength: {
    title: '文字列の長さを調べよう',
    program: `const word = 'cat';
const x = word.length;
const 亀 = new Turtle(x, 2);`,
  },
  joinStrings: {
    title: '文字列をつなごう',
    program: `const start = 'go';
const end = 'al';
const word = start + end;
const 亀 = new Turtle(start.length, word.length);`,
  },
  addOrJoin: {
    title: '数値の足し算と文字列の連結を比べよう',
    program: `const sum = 1 + 2;
const digits = '1' + '2';
const 亀 = new Turtle(sum, digits.length);`,
  },
  decimalTotal: {
    generation: { fillInBlank: arithmetic },
    title: '小数を使って計算しよう（1）',
    program: `const a = 2.5;
const b = 1.5;
const x = a + b;
const 亀 = new Turtle(x, 3);`,
  },
  splitAmount: {
    generation: { fillInBlank: arithmetic },
    title: '小数を使って計算しよう（2）',
    program: `const half = 3 / 2;
const y = half * 4;
const 亀 = new Turtle(2, y);`,
  },
  measureWord: {
    generation: { fillInBlank: lengths },
    title: '文字列を使おう（1）',
    program: `const word = 'blue';
const y = word.length;
const 亀 = new Turtle(1, y);`,
  },
  joinParts: {
    generation: { fillInBlank: references },
    title: '文字列を使おう（2）',
    program: `const start = 's';
const end = 'un';
const word = start + end;
const 亀 = new Turtle(word.length, 4);`,
  },
  readDigits: {
    generation: { fillInBlank: arithmetic },
    title: '数値と文字列を使おう',
    program: `const sum = 2 + 3;
const digits = '2' + '3';
const 亀 = new Turtle(digits.length, sum);`,
  },
  decimalDifference: {
    generation: { bugFix: arithmetic },
    title: '小数を使って計算しよう（1）',
    program: `const a = 3.5;
const b = 1.5;
const y = a - b;
const 亀 = new Turtle(3, y);`,
  },
  halfAmount: {
    generation: { bugFix: arithmetic },
    title: '小数を使って計算しよう（2）',
    program: `const half = 7 / 2;
const x = half + 1.5;
const 亀 = new Turtle(x, 3);`,
  },
  copyWord: {
    generation: { bugFix: references },
    title: '文字列を使おう（1）',
    program: `const color = 'red';
const animal = 'horse';
const word = color;
const 亀 = new Turtle(animal.length, word.length);`,
  },
  makeLabel: {
    generation: { bugFix: references },
    title: '文字列を使おう（2）',
    program: `const start = 're';
const end = 'mix';
const word = start + end;
const 亀 = new Turtle(word.length, 1);`,
  },
  combineDigits: {
    generation: { bugFix: references },
    title: '数値と文字列を使おう',
    program: `const sum = 3 + 1;
const a = '3';
const b = '10';
const digits = a + b;
const 亀 = new Turtle(sum, digits.length);`,
  },
  decimalSum: {
    generation: numberChallenge,
    title: '小数で計算しよう（1）',
    program: `const x = 1.5 + 1.5;
const 亀 = new Turtle(x, 4);`,
  },
  doubleFraction: {
    generation: numberChallenge,
    title: '小数で計算しよう（2）',
    program: `const half = 9 / 2;
const y = half - 0.5;
const 亀 = new Turtle(3, y);`,
  },
  chooseWord: {
    generation: wordChallenge,
    title: '文字列の値を追おう（1）',
    program: `const fruit = 'apple';
const color = 'blue';
const word = fruit;
const x = word.length;
const 亀 = new Turtle(x, color.length);`,
  },
  decimalBalance: {
    generation: numberChallenge,
    title: '二つの計算を追おう',
    program: `const a = 3.5;
const b = 0.5;
const x = a + b;
const y = a - b;
const 亀 = new Turtle(x, y);`,
  },
  buildWord: {
    generation: operandChallenge,
    title: '文字列の値を追おう（2）',
    program: `const start = 'ski';
const end = 'es';
const word = start + end;
const 亀 = new Turtle(start.length, word.length);`,
  },
  chooseDigits: {
    generation: wordChallenge,
    title: '数字を使った文字列を追おう',
    program: `const a = '12';
const b = '345';
const digits = a + b;
const x = digits.length;
const y = x - 2;
const 亀 = new Turtle(x, y);`,
  },
  combineParts: {
    generation: operandChallenge,
    title: '文字列と計算を組み合わせよう',
    program: `const start = 'b';
const end = 'ook';
const word = start + end;
const x = word.length;
const y = x / 2;
const 亀 = new Turtle(x, y);`,
  },
  compareAmounts: {
    generation: numberChallenge,
    title: '小数と式の順序を追おう',
    program: `const a = 1.5;
const b = 0.5;
const x = (a + b) * 2;
const y = (a - b) * 2;
const 亀 = new Turtle(x, y);`,
  },
  twoWords: {
    generation: operandChallenge,
    title: '二つの文字列の変化を追おう',
    program: `const word = 'go';
const mark = '!';
const label = word + mark;
const message = label + mark;
const 亀 = new Turtle(label.length, message.length);`,
  },
  measureLabel: {
    generation: wordChallenge,
    title: '計算結果と文字列を使おう',
    program: `const a = 'go';
const b = 'ing';
const word = a + b;
const half = 3 / 2;
const x = half + 0.5;
const y = word.length - x;
const 亀 = new Turtle(x, y);`,
  },
};
