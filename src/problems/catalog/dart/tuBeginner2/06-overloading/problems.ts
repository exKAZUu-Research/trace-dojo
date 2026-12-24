import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartLibrary1: {
    title: 'ライブラリ(1)',
    program: `// dart:math は、数の計算に使う関数を集めたライブラリ。
import 'dart:math';

void main() {
  final t = Turtle(<0-5>, 0);
  // max(a, b) は、a と b の大きい方の値を返す。
  drawLine(t, max(2, <1-6>));
  t.turnRight();
  drawLine(t, max(1, 0));
}

void drawLine(Turtle t, int steps) {
  for (var i = 0; i < steps; i++) {
    t.forward();
  }
}`,
  },
  dartLibrary2: {
    title: 'ライブラリ(2)',
    program: `// as を付けると、math.max のように取り込んだ先を示して使う。
import 'dart:math' as math;

void main() {
  final t = MyTurtle();
  t.drawLine(<2-7>);
  t.drawLine(0);
}

class MyTurtle {
  final Turtle t = Turtle(<0-7>, 0);

  void drawLine(int steps) {
    // math.min(a, b) は、a と b の小さい方の値を返す。
    final count = math.max(1, math.min(steps, 5));
    for (var i = 0; i < count; i++) {
      t.forward();
    }
  }
}`,
  },
  dartLibrary3: {
    title: 'ライブラリ(3)',
    program: `// show を付けると、選んだ名前だけを取り込む。
import 'dart:math' show max;

void main() {
  final a = <1-4>;
  final b = <2-6>;
  final t = Turtle(<0-3>, 0);
  drawLine(t, max(a, b));
  t.turnRight();
  drawLine(t, difference(a, b));
}

int difference(int a, int b) {
  return max(a, b) - a;
}

void drawLine(Turtle t, int steps) {
  for (var i = 0; i < steps; i++) {
    t.forward();
  }
}`,
  },
  dartOverload1: {
    title: '引数の渡し方(1)',
    program: `void main() {
  final t = CurveTurtle();
  t.drawCurve();
}

class MyTurtle {
  final Turtle t = Turtle(<0-5>, <0-3>);

  // [ ] で囲んだ引数は省略できる。省略すると steps は 2 になる。
  void drawLine([int steps = 2]) {
    for (var i = 0; i < steps; i++) {
      t.forward();
    }
  }
}

class CurveTurtle extends MyTurtle {
  void drawCurve() {
    drawLine(<1-5>);
    t.turnRight();
    drawLine();
  }
}`,
  },
  dartOverload3: {
    title: '引数の渡し方(2)',
    program: `void main() {
  final t = Turtle(<0-2>, <0-3>);
  drawLine(t, largest(1, 2));
  t.turnRight();
  drawLine(t, largest(1, 2, <3-6>));
  t.turnRight();
  drawLine(t, largest(2, 1));
}

int largest(int a, int b, [int c = 0]) {
  var result = a;
  if (b > result) {
    result = b;
  }
  if (c > result) {
    result = c;
  }
  return result;
}

void drawLine(Turtle t, int steps) {
  for (var i = 0; i < steps; i++) {
    t.forward();
  }
}`,
  },
  dartOverload4: {
    title: '引数の渡し方(3)',
    program: `void main() {
  final t = MyTurtle();
  t.move(dy: 1);
  t.move(dx: 1, dy: 3);
  t.move(dx: <1-4>);
  t.move(dy: 1, dx: 1);
}

class MyTurtle {
  final Turtle _t = Turtle(<0-2>, <0-2>);

  // { } で囲んだ引数は、dy: 2 のように名前を付けて渡す。
  void move({int dx = 0, int dy = 0}) {
    for (var i = 0; i < dy; i++) {
      _t.forward();
    }
    _t.turnRight();
    for (var i = 0; i < dx; i++) {
      _t.forward();
    }
    _t.turnLeft();
  }
}`,
  },
  dartRequiredArguments: {
    title: '引数の渡し方(4)',
    program: `void main() {
  final t = Turtle(0, 0);
  drawCorner(t, first: <1-4>, second: 2);
  drawCorner(t, second: <1-4>, first: 2);
}

// required を付けた引数は省略できない。
void drawCorner(Turtle t, {required int first, required int second}) {
  for (var i = 0; i < first; i++) {
    t.forward();
  }
  t.turnRight();
  for (var i = 0; i < second; i++) {
    t.forward();
  }
  t.turnLeft();
}`,
  },
  dartOverloadAndOverride1: {
    title: '省略可能な引数とオーバーライド(1)',
    program: `void main() {
  final ms = <MyTurtle>[MyTurtle(<0-2>), LongTurtle(<3-5>)];
  for (final m in ms) {
    m.drawLine();
    m.t.turnRight();
    m.drawLine(1);
  }
}

class MyTurtle {
  final Turtle t;

  MyTurtle(int x) : t = Turtle(x, <0-3>);

  void drawLine([int steps = 2]) {
    for (var i = 0; i < steps; i++) {
      t.forward();
    }
  }
}

class LongTurtle extends MyTurtle {
  LongTurtle(int x) : super(x);

  @override
  void drawLine([int steps = 3]) {
    for (var i = 0; i < steps; i++) {
      t.forward();
    }
    t.turnLeft();
  }
}`,
  },
  dartOverloadAndOverride3: {
    title: '省略可能な引数とオーバーライド(2)',
    program: `void main() {
  final ms = <MyTurtle>[MyTurtle(<0-5>, 0), DoubleTurtle(<0-5>, 3)];
  for (final m in ms) {
    m.drawLine(1);
    m.t.turnRight();
    m.drawLine();
    m.t.turnRight();
    m.drawLine(1);
  }
}

class MyTurtle {
  final Turtle t;

  MyTurtle(int x, int y) : t = Turtle(x, y);

  void drawLine([int steps = 2]) {
    for (var i = 0; i < steps; i++) {
      t.forward();
    }
  }
}

class DoubleTurtle extends MyTurtle {
  DoubleTurtle(int x, int y) : super(x, y);

  @override
  void drawLine([int steps = 1]) {
    // 親クラス (MyTurtle) の drawLine() を呼び出す。
    super.drawLine(steps * 2);
  }
}`,
  },
  dartChallengeII6StoredDefault: {
    title: '省略したら覚えた値を使う',
    program: `void main() {
  final d = Dial();
  d.act();
  d.amount = 0;
  d.act();
  d.act(1);
  d.amount = 2;
  d.act();
}

class Dial {
  final Turtle t = Turtle(<1-7>, <0-6>);
  int amount = 1;

  // 省略すると、value は null になる。
  void act([int? value]) {
    if (value == null) {
      value = amount;
    }
    if (value > 0) {
      t.forward();
    }
    t.turnRight();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII6OneAndTwoFields: {
    title: '引数の数で変わる設定',
    program: `void main() {
  final d = Dial();
  d.change(2, 1);
  d.move();
  d.change(0);
  d.move();
  d.change(1, 2);
  d.move();
}

class Dial {
  final Turtle t = Turtle(<0-6>, <1-6>);
  int left = 0;
  int right = 0;

  void change(int first, [int second = 0]) {
    left = first;
    right = second;
  }

  void move() {
    if (left > right) {
      t.turnRight();
    } else {
      t.turnLeft();
    }
    t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII6BooleanAndNumber: {
    title: '名前で選ぶ設定',
    program: `void main() {
  final d = Dial();
  d.move(steps: 2);
  d.move(right: true);
  d.move(right: true, steps: 0);
  d.move();
}

class Dial {
  final Turtle t = Turtle(<0-6>, <1-5>);

  void move({int steps = 1, bool right = false}) {
    if (right) {
      t.turnRight();
    }
    for (var i = 0; i < steps; i++) {
      t.forward();
    }
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII6DelegatedOverride: {
    title: '省略した呼び出しが子クラスへ届く',
    program: `void main() {
  final d = Child();
  d.run();
  d.act(0);
  d.run();
}

class Parent {
  final Turtle t = Turtle(<1-6>, <0-5>);

  void run() {
    act();
    t.turnRight();
  }

  void act([int value = 0]) {
    t.forward();
  }
}

class Child extends Parent {
  @override
  void act([int value = 1]) {
    if (value > 0) {
      t.turnLeft();
    }
    t.forward();
    t.turnRight();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII6ChosenSuperSignature: {
    title: 'super に渡す引数を選ぶ',
    program: `void main() {
  final d = Child();
  d.act();
  d.act(2);
  d.act();
}

class Parent {
  final Turtle t = Turtle(<0-4>, <0-5>);

  void act([int value = 0]) {
    if (value == 1) {
      t.turnRight();
    }
    t.forward();
  }
}

class Child extends Parent {
  @override
  void act([int value = 1]) {
    if (value == 1) {
      super.act(1);
      t.turnLeft();
    } else {
      super.act();
    }
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII6LibraryLimit: {
    title: '小さい方と大きい方で決まる回数',
    program: `import 'dart:math';

void main() {
  final t = Turtle(<0-6>, <0-3>);
  advance(t, <3-6>);
  t.turnRight();
  advance(t, 0);
  t.turnLeft();
}

void advance(Turtle t, int request) {
  final count = min(max(request, 1), 3);
  for (var i = 0; i < count; i++) {
    t.forward();
  }
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
