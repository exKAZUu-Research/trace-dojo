import { edits } from '../edits';
import { program } from '../program';

const counter = `class Counter {
public:
  int value = 2;

  void change() {
    value++;
  }
};`;

const position = `class Position {
public:
  int x;
  int y;

  Position(int column, int row) : x(column), y(row) {}
};`;

const meter = `class Meter {
private:
  int value = 3;

public:
  void change(int amount) {
    value += amount;
  }

  int read() {
    return value;
  }
};`;

const ticket = `class Ticket {
private:
  inline static int count = 0;

public:
  int number;

  Ticket() {
    count++;
    number = count;
  }
};`;

const slider = `class Slider {
public:
  int x;

  Slider(int x) : x(x) {}

  void move(int x) {
    this->x += x;
  }
};`;

const serial = `class Badge {
private:
  inline static int serial = 3;

public:
  int id;

  Badge() {
    serial--;
    id = serial;
  }
};`;

export const problems = {
  useMethod: {
    title: 'インスタンスのメソッドを呼ぼう',
    program: program(
      `Counter steps;
steps.change();
Turtle 亀(steps.value, 1);`,
      [],
      counter
    ),
  },
  useConstructor: {
    title: 'コンストラクタで初期値を決めよう',
    program: program(
      `Position start(2, 4);
Position goal(5, 1);
Turtle 亀(start.x, goal.y);`,
      [],
      position
    ),
  },
  useReceiver: {
    title: '操作するインスタンスを区別しよう',
    program: program(
      `Slider first(1);
Slider second(2);
first.move(3);
Turtle 亀(first.x, second.x);`,
      [],
      slider
    ),
  },
  useAccess: {
    title: '非公開の値をメソッドで操作しよう',
    program: program(
      `Meter distance;
distance.change(2);
int x = distance.read();
Turtle 亀(x, 3);`,
      [],
      meter
    ),
  },
  useStatic: {
    title: '共有する値と個別の値を比べよう',
    program: program(
      `Ticket first;
Ticket second;
Turtle 亀(first.number, second.number);`,
      [],
      ticket
    ),
  },
  classUpdate: {
    title: 'メソッドの中の変化を追おう',
    program: program(
      `Counter count;
count.change();
count.change();
Turtle 亀(2, count.value);`,
      [],
      counter
    ),
    generation: edits('updateOperator'),
  },
  classArguments: {
    title: '初期値と座標の対応を考えよう',
    program: program(
      `Position mark(1, 4);
Turtle 亀(mark.y, mark.x);`,
      [],
      position
    ),
    generation: edits('construction'),
  },
  classReceiver: {
    title: '操作を受け取る側を調べよう',
    program: program(
      `Counter left;
Counter right;
right.change();
Turtle 亀(left.value, right.value);`,
      [],
      counter
    ),
    generation: edits('variableReference'),
  },
  classPrivate: {
    title: 'メソッドを通して値を調整しよう',
    program: program(
      `Meter height;
height.change(1);
Turtle 亀(1, height.read());`,
      [],
      meter
    ),
    generation: edits('assignmentOperator'),
  },
  classShared: {
    title: '共通のカウンタで番号を決めよう',
    program: program(
      `Badge first;
Badge next;
Turtle 亀(next.id, first.id);`,
      [],
      serial
    ),
    generation: edits('updateOperator'),
  },
  classCount: {
    title: 'インスタンスの状態を確かめよう',
    program: program(
      `Counter first;
Counter second;
first.change();
Turtle 亀(second.value, first.value);`,
      [],
      counter
    ),
    generation: edits('variableReference'),
  },
  classSetup: {
    title: '生成時に渡した値を確認しよう',
    program: program(
      `Position goal(4, 2);
Turtle 亀(goal.x, goal.y);`,
      [],
      position
    ),
    generation: edits('construction'),
  },
  classField: {
    title: 'インスタンスの属性を確かめよう',
    program: program(
      `Position first(3, 2);
Position last(4, 5);
Turtle 亀(last.x, first.y);`,
      [],
      position
    ),
    generation: edits('member'),
  },
  classRead: {
    title: '内部の値を読み出そう',
    program: program(
      `Meter length;
length.change(2);
Turtle 亀(length.read(), 4);`,
      [],
      meter
    ),
    generation: edits('assignmentOperator'),
  },
  classNumber: {
    title: '番号の変わり方を確かめよう',
    program: program(
      `Badge first;
Badge second;
Badge third;
Turtle 亀(first.id, third.id);`,
      [],
      serial
    ),
    generation: edits('updateOperator'),
  },
  oneCounter: {
    title: 'メソッドで値を動かそう',
    program: program(
      `Counter steps;
steps.change();
Turtle 亀(1, steps.value);`,
      [],
      counter
    ),
    generation: edits('updateOperator'),
  },
  onePosition: {
    title: '地点を初期化しよう',
    program: program(
      `Position stop(2, 5);
Turtle 亀(stop.y, stop.x);`,
      [],
      position
    ),
    generation: edits('member'),
  },
  oneMeter: {
    title: '内部の値を調整しよう',
    program: program(
      `Meter level;
level.change(2);
Turtle 亀(level.read(), level.read());`,
      [],
      meter
    ),
    generation: edits('assignmentOperator'),
  },
  twoSliders: {
    title: '操作する側を切り替えよう',
    program: program(
      `Slider top(1);
Slider bottom(2);
top.move(1);
bottom.move(2);
Turtle 亀(top.x, bottom.x);`,
      [],
      slider
    ),
    generation: edits('variableReference'),
  },
  meterBefore: {
    title: 'メソッドを使う前後を比べよう',
    program: program(
      `Meter depth;
int before = depth.read();
depth.change(1);
Turtle 亀(before, depth.read());`,
      [],
      meter
    ),
    generation: edits('assignmentOperator'),
  },
  sharedSequence: {
    title: '連続して発行した番号を調べよう',
    program: program(
      `Badge first;
Badge next;
Turtle 亀(first.id, next.id);`,
      [],
      serial
    ),
    generation: edits('updateOperator'),
  },
  twoPositions: {
    title: '二つの地点から座標を選ぼう',
    program: program(
      `Position start(2, 1);
Position goal(3, 2);
int x = start.x + goal.x;
Turtle 亀(x, goal.y);`,
      [],
      position
    ),
    generation: edits('member'),
  },
  meterPair: {
    title: '二つの計器の値を組み合わせよう',
    program: program(
      `Meter width;
Meter height;
width.change(1);
height.change(2);
if (width.read() < height.read()) {
  width.change(1);
}
Turtle 亀(width.read(), height.read());`,
      [],
      meter
    ),
    generation: edits('variableReference'),
  },
  classRelay: {
    title: '別のインスタンスに値を渡そう',
    program: program(
      `Slider first(2);
Slider next(3);
first.move(1);
next.move(first.x);
Turtle 亀(first.x, next.x);`,
      [],
      slider
    ),
    generation: edits('assignmentOperator'),
  },
  classWalk: {
    title: 'カウンタで進路を決めよう',
    program: program(
      `Counter left;
Counter right;
right.change();
left.change();
right.change();
Turtle 亀(3, 3);
if (left.value < right.value) {
  亀.左を向く();
}
亀.前に進む();`,
      [],
      counter
    ),
    generation: edits('variableReference'),
  },
} as const;
