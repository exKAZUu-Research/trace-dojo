import { edits } from '../edits';
import { program } from '../program';

export const problems = {
  decimal: {
    title: '小数で計算しよう',
    program: program(`double start = 1.5;
double x = start + 0.5;
Turtle 亀(x, 2);`),
  },
  quotients: {
    title: '割り算の結果を比べよう',
    program: program(`int x = 5 / 2;
double half = 5.0 / 2.0;
int y = half * 2;
Turtle 亀(x, y);`),
  },
  textSize: {
    title: '文字列の長さを調べよう',
    program: program(
      `std::string name = "cat";
int x = name.size();
Turtle 亀(x, 1);`,
      ['string']
    ),
  },
  joinWords: {
    title: '文字列をつなげよう',
    program: program(
      `std::string first = "sun";
std::string last = "day";
std::string word = first + last;
Turtle 亀(first.size(), word.size());`,
      ['string']
    ),
  },
  digits: {
    title: '数と文字列を比べよう',
    program: program(
      `int x = 1 + 2;
std::string first = "1";
std::string text = first + "2";
Turtle 亀(x, text.size());`,
      ['string']
    ),
  },
  decimalSum: {
    title: '小数から座標を求めよう',
    program: program(`double x = 2.5 + 0.5;
Turtle 亀(x, 1);`),
    generation: edits('arithmeticOperator'),
  },
  decimalScale: {
    title: '小数を使って長さを求めよう',
    program: program(`double width = 1.5;
int x = width * 2;
Turtle 亀(x, 2);`),
    generation: edits('arithmeticOperator'),
  },
  wordSize: {
    title: '文字列を位置に使おう',
    program: program(
      `std::string word = "apple";
int y = word.size();
Turtle 亀(3, y);`,
      ['string']
    ),
    generation: edits('member'),
  },
  joinedSize: {
    title: '文字列の組み合わせを考えよう',
    program: program(
      `std::string a = "go";
std::string b = "up";
std::string c = "a";
std::string word = a + c;
Turtle 亀(word.size(), b.size());`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
  sumDigits: {
    title: '数字の扱い方を見分けよう',
    program: program(
      `int x = 3 - 1;
std::string first = "3";
std::string text = first + "1";
Turtle 亀(x, text.size());`,
      ['string']
    ),
    generation: edits('arithmeticOperator'),
  },
  decimalGap: {
    title: '小数の計算を確かめよう',
    program: program(`double x = 3.5 - 1.5;
Turtle 亀(x, 2);`),
    generation: edits('arithmeticOperator'),
  },
  decimalParts: {
    title: '小数を使った式を追おう',
    program: program(`double y = 2.0 / 0.5;
Turtle 亀(2, y);`),
    generation: edits('arithmeticOperator'),
  },
  wordCopy: {
    title: '文字列を変数に入れよう',
    program: program(
      `std::string east = "east";
std::string north = "north";
std::string label = east;
Turtle 亀(label.size(), north.size());`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
  wordPair: {
    title: 'つないだ後の長さを調べよう',
    program: program(
      `std::string prefix = "re";
std::string action = "run";
std::string word = prefix + action;
Turtle 亀(action.size(), word.size());`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
  textAndNumber: {
    title: '数字の並びと計算を追おう',
    program: program(
      `int x = 2 + 3;
std::string first = "2";
std::string last = "33";
std::string text = first + last;
Turtle 亀(x, text.size());`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
  fractionDiff: {
    title: '小数で位置をずらそう',
    program: program(`double y = 2.5 - 0.5;
Turtle 亀(3, y);`),
    generation: edits('arithmeticOperator'),
  },
  fractionWidth: {
    title: '幅を小数で表そう',
    program: program(`double width = 2.0;
double x = width * 0.5;
Turtle 亀(x, 4);`),
    generation: edits('arithmeticOperator'),
  },
  copyText: {
    title: '名前の長さを使おう',
    program: program(
      `std::string city = "Tokyo";
std::string code = "TYO";
std::string label = code;
Turtle 亀(city.size(), label.size());`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
  twoParts: {
    title: '小数の計算をつなげよう',
    program: program(`double half = 1.5;
double y = half + 0.5;
Turtle 亀(2, y);`),
    generation: edits('arithmeticOperator'),
  },
  fullName: {
    title: '二つの文字列を組み合わせよう',
    program: program(
      `std::string name = "Mi";
std::string mark = "!";
std::string label = name + mark;
Turtle 亀(label.size(), name.size());`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
  smallMove: {
    title: '小数で二つの位置を求めよう',
    program: program(`double center = 2.5;
double x = center + 0.5;
double y = center - 1.5;
Turtle 亀(x, y);`),
    generation: edits('arithmeticOperator'),
  },
  nameChange: {
    title: '文字列の代入順を追おう',
    program: program(
      `std::string name = "red";
std::string code = "R";
std::string saved = name;
name = code;
Turtle 亀(saved.size(), name.size());`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
  labelTotal: {
    title: '文字列を順につなげよう',
    program: program(
      `std::string first = "a";
std::string last = "bc";
std::string pair = first + last;
std::string text = pair + first;
Turtle 亀(pair.size(), text.size());`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
  widthChange: {
    title: '中間の計算結果を使おう',
    program: program(`double width = 1.5;
double x = width + 0.5;
double y = x * 2;
Turtle 亀(x, y);`),
    generation: edits('arithmeticOperator'),
  },
  digitChange: {
    title: '文字列と数を組み合わせよう',
    program: program(
      `std::string digit = "3";
std::string pair = "12";
std::string text = digit + pair;
int x = text.size();
int y = x + 2;
Turtle 亀(x, y);`,
      ['string']
    ),
    generation: edits('variableReference'),
  },
} as const;
