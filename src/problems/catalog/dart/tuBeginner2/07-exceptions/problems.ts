import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartException1: {
    title: '例外(1)',
    program: `void main() {
  final m = MyTurtle();
  try {
    m.drawLine();
    m.drawLine();
  } catch (e) {
    m.t.turnRight();
    m.t.forward();
  }
}

class MyTurtle {
  final Turtle t = Turtle(<0-6>, <0-3>);

  void drawLine() {
    for (var i = 0; i < 4; i++) {
      if (!t.canMoveForward()) {
        throw Exception('前に進めない！');
      }
      t.forward();
    }
  }
}`,
  },
  dartException2: {
    title: '例外(2)',
    program: `void main() {
  final m = MyTurtle();
  try {
    m.drawLine();
    m.drawLine();
  } on FormatException {
    // on の後には、受け取る例外の型を書く。
    m.t.turnRight();
    m.t.forward();
  }
}

class MyTurtle {
  final Turtle t = Turtle(<0-6>, <0-3>);

  void drawLine() {
    for (var i = 0; i < 4; i++) {
      if (!t.canMoveForward()) {
        throw StateError('前に進めない！');
      }
      t.forward();
    }
  }
}`,
  },
  dartExceptionParse: {
    title: '例外(3)',
    program: `void main() {
  final t = Turtle(<0-6>, <0-3>);
  final words = ['2', 'right', '1'];
  for (final word in words) {
    try {
      // int.parse は文字列を整数にする。できないと FormatException を投げる。
      moveSteps(t, int.parse(word));
    } on FormatException {
      t.turnRight();
    }
  }
}

void moveSteps(Turtle t, int n) {
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}`,
  },
  dartException4: {
    title: '例外(4)',
    program: `void main() {
  final m = MyTurtle();
  try {
    m.drawLine();
    m.drawLine();
  } catch (e) {
    m.t.forward();
    m.t.turnRight();
  }
}

class MyTurtle {
  final Turtle t = Turtle(<0-6>, <0-3>);

  void drawLine() {
    try {
      for (var i = 0; i < 4; i++) {
        if (!t.canMoveForward()) {
          throw Exception('前に進めない！');
        }
        t.forward();
      }
    } catch (e) {
      t.turnRight();
      rethrow; // catch した例外をもう一度投げる。
    }
  }
}`,
  },
  dartOriginalException1: {
    title: '独自に定義した例外(1)',
    program: `void main() {
  final m = MyTurtle();
  m.drawLine();
  m.drawLine();
}

// Exception を implements したクラスは、独自の例外になる。
class OutOfBoardException implements Exception {}

class MyTurtle {
  final Turtle t = Turtle(<0-6>, <0-3>);

  void drawLine() {
    try {
      for (var i = 0; i < 4; i++) {
        if (!t.canMoveForward()) {
          throw OutOfBoardException();
        }
        t.forward();
      }
    } on OutOfBoardException {
      t.turnRight();
      t.forward();
    }
  }
}`,
  },
  dartOriginalException2: {
    title: '独自に定義した例外(2)',
    program: `void main() {
  final m = MyTurtle(<0-5>);
  try {
    m.drawLine(2);
    m.drawLine(6);
    m.drawLine(1);
  } on OutOfBoardException {
    m.t.turnRight();
    m.t.forward();
  }
  m.t.turnRight();
  m.t.forward();
}

class OutOfBoardException implements Exception {}

class MyTurtle {
  final Turtle t;

  MyTurtle(int x) : t = Turtle(x, <0-4>);

  void drawLine(int steps) {
    for (var i = 0; i < steps; i++) {
      if (!t.canMoveForward()) {
        throw OutOfBoardException();
      }
      t.forward();
    }
  }
}`,
  },
  dartOriginalException3: {
    title: '独自に定義した例外(3)',
    program: `void main() {
  final m = MyTurtle();
  try {
    m.drawSquare();
  } on OutOfBoardException {
    m.t.turnRight();
    m.t.forward();
  } on PaintedException {
    m.t.forward();
    m.t.turnLeft();
  }
}

class OutOfBoardException implements Exception {}

class PaintedException implements Exception {}

class MyTurtle {
  final Turtle t = Turtle(<0-6>, <0-6>);

  void drawSquare() {
    for (var i = 0; i < 4; i++) {
      if (!t.canMoveForward()) {
        throw OutOfBoardException();
      }
      if (t.isFrontPainted()) {
        throw PaintedException();
      }
      t.forward();
      t.turnRight();
    }
  }
}`,
  },
  dartOriginalException5: {
    title: '独自に定義した例外(4)',
    program: `void main() {
  final m = MyTurtle();
  for (var n = 1; n < 4; n++) {
    try {
      m.drawCurve(n);
    } on OutOfBoardException {
      m.t.turnRight();
    } on PaintedException {
      m.t.turnLeft();
    }
  }
}

class OutOfBoardException implements Exception {}

class PaintedException implements Exception {}

class MyTurtle {
  final Turtle t = Turtle(<0-6>, <4-6>);

  void drawCurve(int size) {
    for (var i = 0; i < 4; i++) {
      for (var j = 0; j < size; j++) {
        if (!t.canMoveForward()) {
          throw OutOfBoardException();
        }
        if (t.isFrontPainted()) {
          throw PaintedException();
        }
        t.forward();
      }
      t.turnRight();
    }
  }
}`,
  },
  dartChallengeII7ValidateBeforeMove: {
    title: '動く前に調べて投げる',
    program: `void main() {
  final t = Turtle(<0-6>, <0-4>);
  try {
    advance(t, -1);
    t.turnLeft();
  } catch (e) {
    t.turnRight();
    t.forward();
  }
  t.turnLeft();
  advance(t, 2);
}

void advance(Turtle t, int count) {
  if (count < 0) {
    throw Exception();
  }
  for (var i = 0; i < count; i++) {
    t.forward();
  }
}`,
    generation: generation.exceptions,
  },
  dartChallengeII7LocalRecovery: {
    title: '関数の中で受け止める',
    program: `void main() {
  final t = Turtle(<1-5>, <0-5>);
  visit(t, 0);
  t.turnRight();
  visit(t, 1);
  t.forward();
}

void visit(Turtle t, int value) {
  try {
    t.forward();
    if (value == 0) {
      throw Exception();
    }
    t.turnRight();
  } catch (e) {
    t.turnLeft();
    t.backward();
  }
}`,
    generation: generation.exceptions,
  },
  dartChallengeII7RethrowHeading: {
    title: '途中で受け取って投げ直す',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  try {
    inner(t, 1);
    t.turnLeft();
  } catch (e) {
    t.forward();
    t.forward();
  }
  t.turnLeft();
  t.forward();
}

void inner(Turtle t, int n) {
  try {
    t.forward();
    if (n == 1) {
      throw Exception();
    }
  } catch (e) {
    t.turnRight();
    rethrow;
  }
}`,
    generation: generation.exceptions,
  },
  dartChallengeII7BudgetException: {
    title: '残りがなくなった例外',
    program: `void main() {
  final t = Turtle(<0-6>, <0-4>);
  var remaining = <1-3>;
  try {
    for (var i = 0; i < 3; i++) {
      check(remaining);
      t.forward();
      remaining--;
    }
  } on NoBudgetException {
    t.turnRight();
    t.forward();
  }
  t.turnLeft();
  t.forward();
}

void check(int remaining) {
  if (remaining <= 0) {
    throw NoBudgetException();
  }
}

class NoBudgetException implements Exception {}`,
    generation: generation.exceptions,
  },
  dartChallengeII7CatchEachIteration: {
    title: '毎回受け止める例外',
    program: `void main() {
  final t = Turtle(<0-5>, <0-6>);
  for (var i = 0; i < 3; i++) {
    try {
      check(i);
      t.forward();
    } on SkippedVisitException {
      t.turnRight();
    }
  }
  t.forward();
  t.turnLeft();
}

void check(int n) {
  if (n == 1) {
    throw SkippedVisitException();
  }
}

class SkippedVisitException implements Exception {}`,
    generation: generation.exceptions,
  },
  dartChallengeII7TranslatedException: {
    title: '例外を別の種類に変える',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  try {
    convert(t, 0);
    t.backward();
  } on RouteAlertException {
    t.forward();
    t.turnLeft();
    t.forward();
  }
  t.turnRight();
  t.forward();
}

void convert(Turtle t, int n) {
  try {
    t.forward();
    if (n == 0) {
      throw Exception();
    }
  } catch (e) {
    t.turnRight();
    throw RouteAlertException();
  }
}

class RouteAlertException implements Exception {}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
