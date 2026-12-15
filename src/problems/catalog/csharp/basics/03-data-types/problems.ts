import { generation } from '../generation';

export const problems = {
  decimal: {
    title: '小数を計算して整数に変換しよう',
    program: `double length = 1.5;
double total = length + 1.0;
int x = (int)total;
Turtle 亀 = new Turtle(x, 1);`,
  },
  quotient: {
    title: '整数と小数の割り算を比べよう',
    program: `int pairs = 5 / 2;
double half = 5.0 / 2;
int length = (int)(half * 2);
Turtle 亀 = new Turtle(pairs, length);`,
  },
  stringLength: {
    title: '文字列の長さを調べよう',
    program: `string word = "star";
int x = word.Length;
Turtle 亀 = new Turtle(x, 2);`,
  },
  joinStrings: {
    title: '文字列をつなげよう',
    program: `string start = "sun";
string end = "set";
string word = start + end;
Turtle 亀 = new Turtle(start.Length, word.Length);`,
  },
  addOrJoin: {
    title: '数と文字列を区別しよう',
    program: `int sum = 1 + 2;
string digits = "1" + "2";
Turtle 亀 = new Turtle(sum, digits.Length);`,
  },
  decimalTotal: {
    generation: generation('arithmeticOperator'),
    title: '小数の計算を追おう',
    program: `double width = 2.5;
double x = width + 1.5;
Turtle 亀 = new Turtle((int)x, 2);`,
  },
  splitAmount: {
    generation: generation('arithmeticOperator'),
    title: '小数を使って長さを求めよう',
    program: `double width = 1.5;
double y = width * 2;
Turtle 亀 = new Turtle(2, (int)y);`,
  },
  measureWord: {
    generation: generation('member'),
    title: '文字列から座標を求めよう',
    program: `string word = "line";
int y = word.Length;
Turtle 亀 = new Turtle(2, y);`,
  },
  joinParts: {
    generation: generation('arithmeticOperator'),
    title: '二つの文字列を使おう',
    program: `string left = "sea";
string right = "way";
string path = left + right;
Turtle 亀 = new Turtle(path.Length, 2);`,
  },
  readDigits: {
    generation: generation('variableReference'),
    title: '数字を並べた文字列を使おう',
    program: `string row = "4";
string column = "23";
string label = column + row;
Turtle 亀 = new Turtle(column.Length, label.Length);`,
  },
  decimalDifference: {
    generation: generation('arithmeticOperator'),
    title: '小数から座標を求めよう',
    program: `double length = 3.5;
double y = length - 1.5;
Turtle 亀 = new Turtle(2, (int)y);`,
  },
  halfAmount: {
    generation: generation('arithmeticOperator'),
    title: '小数の計算結果を使おう',
    program: `double width = 2.0;
double x = width / 2;
Turtle 亀 = new Turtle((int)x, 3);`,
  },
  copyWord: {
    generation: generation('variableReference'),
    title: '文字列の代入を追おう',
    program: `string first = "up";
string second = "down";
string label = second;
Turtle 亀 = new Turtle(label.Length, first.Length);`,
  },
  makeLabel: {
    generation: generation('variableReference'),
    title: '文字列を組み合わせよう',
    program: `string start = "go";
string end = "als";
string word = start + end;
Turtle 亀 = new Turtle(start.Length, word.Length);`,
  },
  combineDigits: {
    generation: generation('literal'),
    title: '数の計算と数字の連結を比べよう',
    program: `int sum = 3 + 1;
string label = "2" + "10";
Turtle 亀 = new Turtle(sum, label.Length);`,
  },
  decimalSum: {
    generation: generation('arithmeticOperator'),
    title: '小数を使って位置を求めよう',
    program: `double x = 2.5 + 0.5;
Turtle 亀 = new Turtle((int)x, 1);`,
  },
  doubleFraction: {
    generation: generation('arithmeticOperator'),
    title: '小数を使って幅を決めよう',
    program: `double unit = 2.0;
double width = unit * 2;
Turtle 亀 = new Turtle((int)width, 2);`,
  },
  chooseWord: {
    generation: generation('member', 'variableReference'),
    title: '文字列の長さを位置に使おう',
    program: `string day = "day";
string night = "night";
string label = day;
Turtle 亀 = new Turtle(label.Length, night.Length);`,
  },
  decimalBalance: {
    generation: generation('arithmeticOperator'),
    title: '小数の計算結果を組み合わせよう',
    program: `double center = 3.5;
double x = center - 1.5;
double y = center + 0.5;
Turtle 亀 = new Turtle((int)x, (int)y);`,
  },
  buildWord: {
    generation: generation('arithmeticOperator', 'variableReference'),
    title: 'つなぐ前後の長さを比べよう',
    program: `string prefix = "re";
string stem = "play";
string word = prefix + stem;
Turtle 亀 = new Turtle(word.Length, stem.Length);`,
  },
  chooseDigits: {
    generation: generation('variableReference'),
    title: '数字を表す文字列を組み合わせよう',
    program: `string row = "3";
string seat = "12";
string ticket = row + seat;
Turtle 亀 = new Turtle(ticket.Length, row.Length);`,
  },
  scaleWidth: {
    generation: generation('arithmeticOperator'),
    title: '小数を使って二つの長さを求めよう',
    program: `double unit = 1.5;
double width = unit * 2;
double height = unit * 4;
Turtle 亀 = new Turtle((int)width, (int)height);`,
  },
  compareAmounts: {
    generation: generation('arithmeticOperator'),
    title: '割り算の違いを座標に反映しよう',
    program: `int pairs = 3 / 2;
double half = 3.0 / 2;
int x = pairs * 2;
int y = (int)(half * 2);
Turtle 亀 = new Turtle(x, y);`,
  },
  twoWords: {
    generation: generation('variableReference'),
    title: '文字列を順につなげよう',
    program: `string first = "a";
string second = "bc";
string third = "def";
string prefix = first + second;
string label = prefix + third;
Turtle 亀 = new Turtle(prefix.Length, label.Length);`,
  },
  measureLabel: {
    generation: generation('member', 'variableReference'),
    title: '連結した文字列の長さを計算に使おう',
    program: `string row = "B";
string number = "23";
string label = row + number;
int width = label.Length * 2;
Turtle 亀 = new Turtle(width, label.Length);`,
  },
} as const;
