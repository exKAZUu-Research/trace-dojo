import { edits } from '../edits';
import { program } from '../program';

export const problems = {
  drawCorner: {
    title: '関数を呼び出そう',
    program: program(
      `Turtle 亀(2, 2);
corner(亀);
亀.前に進む();`,
      [],
      `void corner(Turtle& turtle) {
  turtle.前に進む();
  turtle.右を向く();
}`
    ),
  },
  drawSteps: {
    title: '関数に値を渡そう',
    program: program(
      `Turtle 亀(1, 1);
walk(亀, 2);
亀.右を向く();
walk(亀, 3);`,
      [],
      `void walk(Turtle& turtle, int steps) {
  for (int i = 0; i < steps; i++) {
    turtle.前に進む();
  }
}`
    ),
  },
  returnDistance: {
    title: '関数の戻り値を使おう',
    program: program(
      `int x = distance(1, 5);
Turtle 亀(x, 2);`,
      [],
      `int distance(int start, int end) {
  int length = end - start;
  return length;
}`
    ),
  },
  localName: {
    title: '関数内の変数を追おう',
    program: program(
      `int x = 2;
int y = shifted(x);
Turtle 亀(x, y);`,
      [],
      `int shifted(int x) {
  x += 3;
  return x;
}`
    ),
  },
  nestedCall: {
    title: '関数から関数を呼び出そう',
    program: program(
      `int x = perimeter(1, 2);
Turtle 亀(x, 3);`,
      [],
      `int twice(int value) {
  int result = value * 2;
  return result;
}

int perimeter(int width, int height) {
  int sum = width + height;
  int length = twice(sum);
  return length;
}`
    ),
  },
  skipCall: {
    title: '条件の中での呼び出しを追おう',
    program: program(
      `Turtle 亀(2, 2);
bool ready = true;
if (!ready && enough(1)) {
  亀.後に戻る();
}
if (ready && enough(2)) {
  亀.前に進む();
}
if (!ready || enough(3)) {
  亀.右を向く();
}
if (ready || enough(4)) {
  亀.前に進む();
}`,
      [],
      `bool enough(int steps) {
  bool valid = steps >= 2;
  return valid;
}`
    ),
  },
  addOffset: {
    title: '引数から位置を求めよう',
    program: program(
      `int x = shift(3);
Turtle 亀(x, 1);`,
      [],
      `int shift(int start) {
  int end = start + 1;
  return end;
}`
    ),
    generation: edits('arithmeticOperator'),
  },
  pickPair: {
    title: '二つの引数を使おう',
    program: program(
      `int y = combine(1, 2);
Turtle 亀(3, y);`,
      [],
      `int combine(int first, int second) {
  int total = first * 2 + second;
  return total;
}`
    ),
    generation: edits('construction'),
  },
  useResult: {
    title: '呼び出し元で使う値を選ぼう',
    program: program(
      `int x = adjust(3);
Turtle 亀(x, 2);`,
      [],
      `int adjust(int start) {
  int end = start - 2;
  return end;
}`
    ),
    generation: edits('return'),
  },
  localUpdate: {
    title: '関数の中の更新を追おう',
    program: program(
      `int x = 3;
int y = shift(x);
Turtle 亀(x, y);`,
      [],
      `int shift(int value) {
  value -= 2;
  return value;
}`
    ),
    generation: edits('assignmentOperator'),
  },
  guardCall: {
    title: '条件と呼び出しの関係を調べよう',
    program: program(
      `Turtle 亀(2, 2);
bool ready = false;
if (ready || fits(2)) {
  亀.前に進む();
}`,
      [],
      `bool fits(int width) {
  bool small = width <= 3;
  return small;
}`
    ),
    generation: edits('logicalOperator'),
  },
  tripLength: {
    title: '引数と計算結果を確かめよう',
    program: program(
      `int x = route(2, 1);
Turtle 亀(x, 1);`,
      [],
      `int route(int width, int height) {
  int length = width + height * 2;
  return length;
}`
    ),
    generation: edits('construction'),
  },
  scaledInput: {
    title: '引数に応じた計算を追おう',
    program: program(
      `int y = scale(2);
Turtle 亀(1, y);`,
      [],
      `int scale(int size) {
  int result = size * 2;
  return result;
}`
    ),
    generation: edits('arithmeticOperator'),
  },
  changedResult: {
    title: '変数と戻り値を比べよう',
    program: program(
      `int y = move(4);
Turtle 亀(1, y);`,
      [],
      `int move(int start) {
  int end = start - 1;
  return end;
}`
    ),
    generation: edits('return'),
  },
  localCopy: {
    title: '関数内外の値を確かめよう',
    program: program(
      `int y = 2;
int x = step(y);
Turtle 亀(x, y);`,
      [],
      `int step(int value) {
  value++;
  return value;
}`
    ),
    generation: edits('updateOperator'),
  },
  insideCall: {
    title: '関数を呼ぶ順番を追おう',
    program: program(
      `int x = move(2);
Turtle 亀(x, 3);`,
      [],
      `int adjust(int x) {
  x += 1;
  return x;
}

int move(int x) {
  int end = adjust(x);
  return end * 2;
}`
    ),
    generation: edits('assignmentOperator'),
  },
  startAt: {
    title: '引数に応じて位置を決めよう',
    program: program(
      `int x = step(4);
Turtle 亀(x, 1);`,
      [],
      `int step(int x) {
  x--;
  return x;
}`
    ),
    generation: edits('updateOperator'),
  },
  rowLength: {
    title: '関数で長さを求めよう',
    program: program(
      `int y = length(3);
Turtle 亀(2, y);`,
      [],
      `int length(int count) {
  int size = count * 2;
  return size;
}`
    ),
    generation: edits('arithmeticOperator'),
  },
  takeValue: {
    title: '関数から値を受け取ろう',
    program: program(
      `int x = choose(2, 4);
Turtle 亀(x, 2);`,
      [],
      `int choose(int first, int last) {
  int center = (first + last) / 2;
  return center;
}`
    ),
    generation: edits('return'),
  },
  twoCalls: {
    title: '同じ関数を二度使おう',
    program: program(
      `int x = shift(2);
int y = shift(4);
Turtle 亀(x, y);`,
      [],
      `int shift(int n) {
  n += 2;
  return n;
}`
    ),
    generation: edits('assignmentOperator'),
  },
  moveCount: {
    title: '引数と繰り返しを組み合わせよう',
    program: program(
      `Turtle 亀(1, 1);
walk(亀, 2);
亀.右を向く();`,
      [],
      `void walk(Turtle& turtle, int steps) {
  for (int i = 0; i < steps; i++) {
    turtle.前に進む();
  }
}`
    ),
    generation: edits('comparisonOperator'),
  },
  testValue: {
    title: '関数が返す条件で進もう',
    program: program(
      `Turtle 亀(3, 1);
if (fits(2)) {
  亀.左を向く();
}
亀.前に進む();`,
      [],
      `bool fits(int width) {
  bool small = width < 2;
  return small;
}`
    ),
    generation: edits('comparisonOperator'),
  },
  weightedSteps: {
    title: '二つの引数で距離を求めよう',
    program: program(
      `int x = path(2, 1);
int y = x - 2;
Turtle 亀(x, y);`,
      [],
      `int path(int steps, int turns) {
  int length = steps * 2 + turns;
  return length;
}`
    ),
    generation: edits('construction'),
  },
  chainedCalls: {
    title: '関数の結果を次の引数にしよう',
    program: program(
      `int x = step(3);
int y = step(x);
Turtle 亀(x, y);`,
      [],
      `int step(int start) {
  start++;
  return start;
}`
    ),
    generation: edits('updateOperator'),
  },
  nestedSteps: {
    title: '呼び出しの前後で値を変えよう',
    program: program(
      `int x = shift(3);
int y = adjust(x);
Turtle 亀(x, y);`,
      [],
      `int adjust(int value) {
  value -= 1;
  return value;
}

int shift(int start) {
  int value = adjust(start);
  value++;
  return value;
}`
    ),
    generation: edits('assignmentOperator'),
  },
  optionalWalk: {
    title: '条件で関数の呼び出しを選ぼう',
    program: program(
      `Turtle 亀(2, 2);
bool ready = true;
if (ready && fits(4)) {
  亀.左を向く();
}
if (ready || fits(2)) {
  亀.前に進む();
}`,
      [],
      `bool fits(int width) {
  bool small = width <= 3;
  return small;
}`
    ),
    generation: edits('logicalOperator'),
  },
} as const;
