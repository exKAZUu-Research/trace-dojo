import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartStaticMethod2: {
    title: '静的メソッド(1)',
    program: `void main() {
  final t1 = Turtle(<0-3>, <0-4>);
  final t2 = Turtle(<3-7>, <0-5>);
  Controller.moveTwoSteps(t1);
  Controller.moveTwoSteps(t2);
  t1.forward();
}

class Controller {
  static void moveTwoSteps(Turtle t) {
    t.forward();
    t.forward();
  }
}`,
  },
  dartStaticMethod4: {
    title: '静的メソッド(2)',
    program: `void main() {
  final t1 = Turtle(0, 0);
  final t2 = Turtle(1, 1);
  Controller.drawSquare(t1, <3-6>);
  final t3 = Turtle(2, 2);
  Controller.drawSquare(t2, 3);
  Controller.drawSquare(t3, <2-5>);
}

class Controller {
  static void drawSquare(Turtle t, int size) {
    for (var i = 0; i < 4; i++) {
      drawLine(t, size - 1);
      t.turnRight();
    }
  }

  static void drawLine(Turtle t, int n) {
    for (var i = 0; i < n; i++) {
      t.forward();
    }
  }
}`,
  },
  dartStaticField1: {
    title: '静的フィールド(1)',
    program: `void main() {
  final t1 = Turtle(<0-3>, 0);
  Controller.moveTwoSteps(t1);
  final t2 = Turtle(<3-7>, <1-5>);
  Controller.moveTwoSteps(t2);
  t1.turnRight();
  for (var i = 0; i < Controller.stepCount; i++) {
    t1.forward();
  }
}

class Controller {
  static int stepCount = 0;

  static void moveTwoSteps(Turtle t) {
    t.forward();
    stepCount++;
    t.forward();
    stepCount++;
  }
}`,
  },
  dartStaticField2: {
    title: '静的フィールド(2)',
    program: `void main() {
  final t1 = MyTurtle(<0-3>);
  t1.moveForward();
  Settings.speed = <1-3>;
  final t2 = MyTurtle(<3-7>);
  t1.moveForward();
  t2.moveForward();
}

class Settings {
  static int speed = <2-4>;
}

class MyTurtle {
  final Turtle _t;

  MyTurtle(int x) : _t = Turtle(x, 0);

  void moveForward() {
    for (var i = 0; i < Settings.speed; i++) {
      _t.forward();
    }
  }
}`,
  },
  dartStaticField4: {
    title: '静的フィールド(3)',
    program: `void main() {
  final t1 = AcceleratedTurtle();
  final t2 = SquareTurtle();
  t1.drawLine();
  t2.drawSquare();
  Settings.speed = <1-4>;
  t1.drawLine();
}

class Settings {
  static int speed = <1-4>;
}

class AcceleratedTurtle {
  final Turtle _t = Turtle(0, 0);

  void drawLine() {
    for (var i = 0; i < Settings.speed; i++) {
      _t.forward();
    }
    Settings.speed++;
  }
}

class SquareTurtle {
  final Turtle _t = Turtle(1, 1);

  void drawSquare() {
    for (var i = 0; i < 4; i++) {
      for (var j = 0; j < Settings.speed; j++) {
        _t.forward();
      }
      _t.turnRight();
    }
  }
}`,
  },
  dartStaticField6: {
    title: '静的フィールド(4)',
    program: `void main() {
  final t1 = MyTurtle(<0-3>, 0);
  final t2 = MyTurtle(<3-7>, 0);
  t1.moveForward();
  t2.moveForward();
  t1.base++;
  Settings.additionalSpeed++;
  t1.moveForward();
  t2.moveForward();
}

class Settings {
  static int additionalSpeed = 0;
}

class MyTurtle {
  final Turtle _t;
  int base = 1;

  MyTurtle(int x, int y) : _t = Turtle(x, y);

  void moveForward() {
    for (var i = 0; i < base + Settings.additionalSpeed; i++) {
      _t.forward();
    }
  }
}`,
  },
  dartStaticConst: {
    title: '静的フィールド(5)',
    program: `void main() {
  final t1 = Turtle(<0-2>, <0-3>);
  final t2 = Turtle(<4-7>, <4-7>);
  Rule.apply(t1);
  t2.turnRight();
  t2.turnRight();
  Rule.apply(t2);
}

class Rule {
  // static const の値は、後から変えられない。
  static const steps = 3;
  static const corner = 1;

  static void apply(Turtle t) {
    for (var i = 0; i < steps; i++) {
      t.forward();
      if (i == corner) {
        t.turnRight();
      }
    }
  }
}`,
  },
  dartChallengeII4ConstructionTotal: {
    title: '作った数を全員で数える',
    program: `void main() {
  final a = Shared(<0-2>);
  a.mark();
  final b = Shared(<3-6>);
  a.mark();
  b.mark();
  b.t.turnLeft();
  b.t.forward();
}

class Shared {
  static int total = 0;
  final Turtle t;

  Shared(int x) : t = Turtle(x, <0-5>) {
    total++;
  }

  void mark() {
    if (total == 2) {
      t.turnRight();
    }
    t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII4CommonBudget: {
    title: '残りを分け合う',
    program: `void main() {
  final a = Shared(<1-3>);
  final b = Shared(<4-6>);
  a.use();
  b.use();
  a.use();
  b.use();
}

class Shared {
  static int left = 3;
  final Turtle _t;

  Shared(int x) : _t = Turtle(x, <0-6>);

  void use() {
    if (left > 0) {
      _t.forward();
      left--;
    }
    _t.turnLeft();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII4DefaultSnapshot: {
    title: '共有の値を写した時点',
    program: `void main() {
  final a = Shared(<0-2>);
  Shared.defaultMode = 2;
  final b = Shared(<4-7>);
  a.move();
  b.move();
  a.move();
}

class Shared {
  static int defaultMode = 1;
  final Turtle _t;
  final int _mode;

  Shared(int x) : _t = Turtle(x, <1-7>), _mode = defaultMode;

  void move() {
    if (_mode == 1) {
      _t.turnRight();
    } else {
      _t.turnLeft();
    }
    _t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII4SharedMode: {
    title: '一方が変えたモードをもう一方が使う',
    program: `void main() {
  final a = Shared(<1-3>);
  final b = Shared(<5-7>);
  a.move();
  a.flip();
  b.move();
  b.flip();
  a.move();
}

class Shared {
  static bool right = true;
  final Turtle _t;

  Shared(int x) : _t = Turtle(x, <1-6>) {
    _t.forward();
  }

  void flip() {
    right = !right;
  }

  void move() {
    if (right) {
      _t.turnRight();
    } else {
      _t.turnLeft();
    }
    _t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII4OffsetReturn: {
    title: '共有の差分を使う計算',
    program: `void main() {
  final first = Offset.position(<0-3>);
  final a = Turtle(first, <0-6>);
  Offset.shift = 4;
  final second = Offset.position(<0-2>);
  final b = Turtle(second, <0-6>);
  a.forward();
  b.turnRight();
  b.forward();
  b.turnLeft();
  b.forward();
}

class Offset {
  static int shift = 0;

  static int position(int origin) {
    return origin + shift;
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII4IssuedNumber: {
    title: '作った順に番号を付ける',
    program: `void main() {
  final a = Shared(<0-2>);
  final b = Shared(<4-7>);
  a.mark();
  b.mark();
  a.mark();
}

class Shared {
  static int sequence = 0;
  final Turtle _t;
  int number = 0;

  Shared(int x) : _t = Turtle(x, <1-7>) {
    number = sequence;
    sequence++;
  }

  void mark() {
    if (number == 0) {
      _t.turnRight();
    } else {
      _t.turnLeft();
    }
    _t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII4ReadTiming: {
    title: '共有の値を読む時点',
    program: `void main() {
  final a = Shared(<1-3>);
  final b = Shared(<4-6>);
  final saved = Shared.count;
  Shared.increment();
  a.compare(saved);
  b.compare(Shared.count);
  Shared.increment();
  b.compare(saved);
}

class Shared {
  static int count = 1;
  final Turtle _t;

  Shared(int x) : _t = Turtle(x, <0-6>);

  static void increment() {
    count++;
  }

  void compare(int old) {
    if (old < count) {
      _t.turnLeft();
    }
    _t.forward();
  }
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
