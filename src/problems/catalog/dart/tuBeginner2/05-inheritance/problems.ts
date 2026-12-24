import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartInheritance1: {
    title: '継承(1)',
    program: `void main() {
  final t = CurveTurtle();
  t.drawCurve();
}

class MyTurtle {
  final Turtle t = Turtle(<0-5>, <0-5>);

  void drawLine() {
    t.forward();
    t.forward();
  }
}

class CurveTurtle extends MyTurtle {
  void drawCurve() {
    drawLine();
    t.turnRight();
    drawLine();
  }
}`,
  },
  dartInheritance3: {
    title: '継承(2)',
    program: `void main() {
  final t = CurveTurtle(<0-3>);
  t.drawCurve();
  t.drawLine();
}

class MyTurtle {
  final Turtle t;

  MyTurtle(int x, int y) : t = Turtle(x, y);

  void drawLine() {
    t.forward();
    t.forward();
  }
}

class CurveTurtle extends MyTurtle {
  CurveTurtle(int p) : super(p, p + <0-3>);

  void drawCurve() {
    drawLine();
    t.turnRight();
    drawLine();
  }
}`,
  },
  dartInheritance4: {
    title: '継承(3)',
    program: `void main() {
  final t = SquareTurtle();
  t.drawSquare();
}

class MyTurtle {
  final Turtle t = Turtle(<0-5>, <0-5>);

  void drawLine() {
    t.forward();
    t.forward();
  }
}

class CurveTurtle extends MyTurtle {
  void drawCurve() {
    drawLine();
    t.turnRight();
    drawLine();
  }
}

class SquareTurtle extends CurveTurtle {
  void drawSquare() {
    drawCurve();
    t.turnRight();
    drawCurve();
  }
}`,
  },
  dartOverride1: {
    title: 'オーバーライド(1)',
    program: `void main() {
  final t = FastTurtle();
  t.drawLine();
}

class MyTurtle {
  final Turtle t = Turtle(<0-7>, <0-2>);

  void drawLine() {
    for (var i = 0; i < length(); i++) {
      t.forward();
    }
  }

  int length() {
    return 2;
  }
}

class FastTurtle extends MyTurtle {
  @override
  int length() {
    return <3-6>;
  }
}`,
  },
  dartOverride2: {
    title: 'オーバーライド(2)',
    program: `void main() {
  final t = SuperFastTurtle();
  t.drawLine();
}

class MyTurtle {
  final Turtle t = Turtle(<0-7>, <0-2>);

  void drawLine() {
    for (var i = 0; i < length(); i++) {
      t.forward();
    }
  }

  int length() {
    return <1-4>;
  }
}

class FastTurtle extends MyTurtle {
  @override
  int length() {
    // 親クラス (MyTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}

class SuperFastTurtle extends FastTurtle {
  @override
  int length() {
    // 親クラス (FastTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}`,
  },
  dartOverride3: {
    title: 'オーバーライド(3)',
    program: `void main() {
  final t = FastCurveTurtle();
  t.draw();
}

class MyTurtle {
  final Turtle t = Turtle(<0-4>, <0-4>);

  void draw() {
    for (var i = 0; i < length(); i++) {
      t.forward();
    }
  }

  int length() {
    return <1-3>;
  }
}

class FastCurveTurtle extends MyTurtle {
  @override
  void draw() {
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
    t.turnRight();
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
  }

  @override
  int length() {
    // 親クラス (MyTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}`,
  },
  dartPolymorphism1: {
    title: 'ポリモルフィズム(1)',
    program: `void main() {
  final ts = <MyTurtle>[MyTurtle(0, <0-3>), FastTurtle(<1-4>)];
  for (final t in ts) {
    t.drawLine();
  }
}

class MyTurtle {
  final Turtle t;

  MyTurtle(int x, int y) : t = Turtle(x, y);

  void drawLine() {
    for (var i = 0; i < length(); i++) {
      t.forward();
    }
  }

  int length() {
    return 2;
  }
}

class FastTurtle extends MyTurtle {
  FastTurtle(int p) : super(p, p);

  @override
  int length() {
    return 3;
  }
}`,
  },
  dartPolymorphism2: {
    title: 'ポリモルフィズム(2)',
    program: `void main() {
  final ts = <MyTurtle>[FastTurtle(<4-7>), CurveTurtle(<0-3>)];
  for (final t in ts) {
    t.draw();
  }
}

class MyTurtle {
  final Turtle t;

  MyTurtle(int x, int y) : t = Turtle(x, y);

  void draw() {
    for (var i = 0; i < length(); i++) {
      t.forward();
    }
  }

  int length() {
    return 2;
  }
}

class FastTurtle extends MyTurtle {
  FastTurtle(int p) : super(p, 0);

  @override
  int length() {
    return 3;
  }
}

class CurveTurtle extends MyTurtle {
  CurveTurtle(int p) : super(p, p + 1);

  @override
  void draw() {
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
    t.turnRight();
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
  }
}`,
  },
  dartPolymorphism3: {
    title: 'ポリモルフィズム(3)',
    program: `void main() {
  final t1 = MyTurtle(<0-5>, 4);
  final t2 = LongTurtle(<0-4>, 0);
  drawSides(t1);
  drawSides(t2);
}

void drawSides(MyTurtle m) {
  for (var i = 0; i < 3; i++) {
    m.draw();
    m.t.turnRight();
  }
}

class MyTurtle {
  final Turtle t;

  MyTurtle(int x, int y) : t = Turtle(x, y);

  void draw() {
    t.forward();
    t.forward();
  }
}

class LongTurtle extends MyTurtle {
  LongTurtle(int x, int y) : super(x, y);

  @override
  void draw() {
    super.draw();
    t.forward();
  }
}`,
  },
  dartChallengeII5ProtectedCounter: {
    title: '継承した数を子クラスで変える',
    program: `void main() {
  final b = Boost();
  b.act();
  b.boost();
  b.act();
  b.act();
}

class Base {
  final Turtle t = Turtle(<0-6>, <1-6>);
  int count = 0;

  void act() {
    count++;
    if (count > 2) {
      t.turnRight();
    }
    t.forward();
  }
}

class Boost extends Base {
  void boost() {
    count += 2;
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII5SuperSuffix: {
    title: '親クラスの動きの後に付け足す',
    program: `void main() {
  final a = Returner();
  a.act();
  a.t.turnLeft();
  a.act();
  a.t.forward();
}

class Base {
  final Turtle t = Turtle(<0-6>, <0-5>);

  void act() {
    t.forward();
    t.turnRight();
    t.forward();
  }
}

class Returner extends Base {
  @override
  void act() {
    super.act();
    t.backward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII5ConstructorTransform: {
    title: '親クラスへ渡す値を変える',
    program: `void main() {
  final a = Shifted(1);
  a.act();
  a.act();
  a.t.turnLeft();
  a.act();
}

class Base {
  final Turtle t = Turtle(<1-6>, <0-5>);
  int mode;

  Base(this.mode);

  void act() {
    if (mode == 2) {
      t.turnRight();
    }
    t.forward();
    mode--;
  }
}

class Shifted extends Base {
  Shifted(int value) : super(value + 1) {
    mode++;
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII5TemplateDispatch: {
    title: '親クラスの組み合わせから子クラスを呼ぶ',
    program: `void main() {
  final a = Alternating();
  a.pair();
  a.pair();
}

class Base {
  final Turtle t = Turtle(<0-5>, <1-6>);
  int count = 0;

  void unit() {
    t.forward();
  }

  void pair() {
    unit();
    unit();
  }
}

class Alternating extends Base {
  @override
  void unit() {
    count++;
    if (count % 2 == 0) {
      t.turnRight();
    }
    t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII5ReboundBase: {
    title: '同じ変数から違う子クラスを呼ぶ',
    program: `void main() {
  final a = Left(<2-4>);
  final b = Right(<4-6>);
  Base selected = a;
  selected.act();
  selected = b;
  selected.act();
  selected = a;
  selected.act();
  b.act();
}

class Base {
  final Turtle t;

  Base(int x) : t = Turtle(x, <1-6>);

  void act() {
    t.forward();
  }
}

class Left extends Base {
  Left(int x) : super(x);

  @override
  void act() {
    t.turnLeft();
    t.forward();
  }
}

class Right extends Base {
  Right(int x) : super(x);

  @override
  void act() {
    t.forward();
    t.turnRight();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII5SuperChain: {
    title: '三段階の super',
    program: `void main() {
  final a = Last();
  a.act();
  a.t.turnRight();
  a.act();
  a.t.backward();
}

class Base {
  final Turtle t = Turtle(<0-4>, <1-6>);

  void act() {
    t.forward();
    t.turnRight();
  }
}

class Middle extends Base {
  @override
  void act() {
    super.act();
    t.forward();
  }
}

class Last extends Middle {
  @override
  void act() {
    super.act();
    t.turnLeft();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII5StateOverride: {
    title: '時々だけ親クラスの動きを使う',
    program: `void main() {
  final a = Alternating();
  a.act();
  a.act();
  a.act();
  a.act();
}

class Base {
  final Turtle t = Turtle(<0-5>, <1-6>);

  void act() {
    t.forward();
  }
}

class Alternating extends Base {
  int count = 0;

  @override
  void act() {
    count++;
    if (count % 2 == 1) {
      super.act();
    } else {
      t.turnRight();
      t.forward();
    }
  }
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
