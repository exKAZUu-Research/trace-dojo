import { edits } from '../edits';
import { program } from '../program';

export const problems = {
  inferArguments: {
    title: '引数から型が決まる関数を使おう',
    program: program(
      `int whole = std::max(1, 5) / 2;
double half = std::max(1.0, 5.0) / 2;
Turtle 亀(whole * 2, half * 2);`,
      ['algorithm']
    ),
  },
  specifyArguments: {
    title: '型を指定して計算を比べよう',
    program: program(
      `int whole = std::min<int>(3, 4) / 2;
double half = std::min<double>(3, 4) / 2;
Turtle 亀(whole * 2, half * 2);`,
      ['algorithm']
    ),
  },
  pairTypes: {
    title: '型の異なる二つの値を組にしよう',
    program: program(
      `std::pair<int, double> lengths(3, 5);
double x = lengths.first / 2;
double y = lengths.second / 2;
Turtle 亀(x * 2, y * 2);`,
      ['utility']
    ),
  },
  vectorTypes: {
    title: '要素の型で計算を比べよう',
    program: program(
      `std::vector<int> widths = {3, 1};
std::vector<double> heights = {3.0, 1.0};
double x = widths[0] / 2;
double y = heights[0] / 2;
Turtle 亀(x * 2, y * 2);`,
      ['vector']
    ),
  },
  nestedTypes: {
    title: '組を並べて順番に処理しよう',
    program: program(
      `std::vector<std::pair<int, double>> moves = {{3, 1.5}, {1, 0.5}};
int x = 0;
double y = 0.0;
for (auto move : moves) {
  x += move.first / 2;
  y += move.second;
}
Turtle 亀(x, y);`,
      ['utility', 'vector']
    ),
  },
  selectFunction: {
    title: '二つの候補から値を選ぼう',
    program: program(
      `int position = std::min(2, 5);
Turtle 亀(position, 3);`,
      ['algorithm']
    ),
    generation: edits('call'),
  },
  typedFunction: {
    title: '計算に使う型を考えよう',
    program: program(
      `double distance = std::max<double>(3, 1) / 2;
Turtle 亀(1, distance * 2);`,
      ['algorithm']
    ),
    generation: edits('typeArgument'),
  },
  pairedValuesByType: {
    title: '組の中の値を選ぼう',
    program: program(
      `std::pair<int, double> spans(3, 5);
double half = spans.second / 2;
Turtle 亀(half * 2, 1);`,
      ['utility']
    ),
    generation: edits('member'),
  },
  vectorType: {
    title: '可変長の配列で要素の型を考えよう',
    program: program(
      `std::vector<int> values = {5, 2};
double half = values[0] / 2;
Turtle 亀(half * 2, values[1]);`,
      ['vector']
    ),
    generation: edits('typeArgument'),
  },
  pairList: {
    title: '組を順番にたどって集計しよう',
    program: program(
      `std::vector<std::pair<int, int>> marks = {{2, 1}, {1, 3}};
int sum = 0;
for (auto mark : marks) {
  sum += mark.first;
}
Turtle 亀(marks.size(), sum);`,
      ['utility', 'vector']
    ),
    generation: edits('member'),
  },
  compareValues: {
    title: '引数に応じて値を選ぼう',
    program: program(
      `double length = std::max(1.5, 2.5);
Turtle 亀(2, length * 2);`,
      ['algorithm']
    ),
    generation: edits('call'),
  },
  explicitType: {
    title: '型を指定した関数の結果を確かめよう',
    program: program(
      `double half = std::min<int>(5, 6) / 2;
Turtle 亀(half * 2, 3);`,
      ['algorithm']
    ),
    generation: edits('typeArgument'),
  },
  pairFields: {
    title: '組の値と計算結果を確かめよう',
    program: program(
      `std::pair<int, double> sizes(5, 3);
double half = sizes.first / 2;
Turtle 亀(1, half * 2);`,
      ['utility']
    ),
    generation: edits('member'),
  },
  vectorDivision: {
    title: '要素を使った計算を確かめよう',
    program: program(
      `std::vector<double> values = {2, 3};
double half = values[1] / 2;
Turtle 亀(values[0], half * 2);`,
      ['vector']
    ),
    generation: edits('typeArgument'),
  },
  pairSum: {
    title: '組の集計結果を確かめよう',
    program: program(
      `std::vector<std::pair<int, int>> steps = {{1, 3}, {2, 2}};
int total = 0;
for (auto step : steps) {
  total += step.second;
}
Turtle 亀(total, 2);`,
      ['utility', 'vector']
    ),
    generation: edits('member'),
  },
  pickLimit: {
    title: '関数を使って位置を選ぼう',
    program: program(
      `int y = std::max(4, 2);
Turtle 亀(1, y);`,
      ['algorithm']
    ),
    generation: edits('call'),
  },
  typedMinimum: {
    title: '型の指定と割り算を追おう',
    program: program(
      `double half = std::min<double>(5, 3) / 2;
Turtle 亀(half * 2, 2);`,
      ['algorithm']
    ),
    generation: edits('typeArgument'),
  },
  singlePair: {
    title: '組の値で座標を決めよう',
    program: program(
      `std::pair<int, int> point(4, 1);
Turtle 亀(point.second, point.first);`,
      ['utility']
    ),
    generation: edits('member'),
  },
  twoCandidates: {
    title: '関数と組を組み合わせよう',
    program: program(
      `std::pair<int, int> bounds(2, 5);
int x = std::min(bounds.first, bounds.second);
Turtle 亀(x, bounds.first);`,
      ['algorithm', 'utility']
    ),
    generation: edits('call'),
  },
  twoHalves: {
    title: '配列の要素を分けて計算しよう',
    program: program(
      `std::vector<double> widths = {3, 5};
double left = widths[0] / 2;
double right = widths[1] / 2;
Turtle 亀(left * 2, right * 2);`,
      ['vector']
    ),
    generation: edits('typeArgument'),
  },
  changedPair: {
    title: '組の片方を更新しよう',
    program: program(
      `std::pair<int, int> lengths(2, 3);
lengths.first += 1;
int total = lengths.first + lengths.second;
Turtle 亀(lengths.second, total);`,
      ['utility']
    ),
    generation: edits('member'),
  },
  vectorChoice: {
    title: '要素を比較して計算しよう',
    program: program(
      `std::vector<int> values = {3, 5};
int length = std::max(values[0], values[1]);
int half = length / 2;
Turtle 亀(half, length);`,
      ['vector', 'algorithm']
    ),
    generation: edits('call'),
  },
  pairFilter: {
    title: '組の項目を比べて集計しよう',
    program: program(
      `std::vector<std::pair<int, int>> points = {{1, 2}, {3, 1}};
int total = 0;
for (auto point : points) {
  if (point.second > 1) {
    total += point.first;
  }
}
Turtle 亀(total, points.size());`,
      ['utility', 'vector']
    ),
    generation: edits('member'),
  },
  rangeChoice: {
    title: '候補を順番に比較しよう',
    program: program(
      `std::vector<int> heights = {3, 1, 4};
int selected = 2;
for (int height : heights) {
  selected = std::max(selected, height);
}
Turtle 亀(heights.size(), selected);`,
      ['algorithm', 'vector']
    ),
    generation: edits('call'),
  },
  typedSum: {
    title: '型に応じて計算した値を集めよう',
    program: program(
      `std::vector<int> widths = {1, 3, 2};
double total = 0.0;
for (auto width : widths) {
  total += width / 2;
}
Turtle 亀(total, widths.size());`,
      ['vector']
    ),
    generation: edits('typeArgument'),
  },
} as const;
