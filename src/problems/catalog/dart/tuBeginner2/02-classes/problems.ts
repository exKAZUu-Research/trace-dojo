import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartMakeClass1: {
    title: 'クラスを作ろう(1)',
    program: `void main() {
  final t = MyTurtle();
  t.moveForward();
  t.speed = <1-5>;
  t.moveForward();
}

class MyTurtle {
  final Turtle t = Turtle(<0-7>, 0);
  int speed = 2;

  void moveForward() {
    for (var i = 0; i < speed; i++) {
      t.forward();
    }
  }
}`,
  },
  dartMakeClass3: {
    title: 'クラスを作ろう(2)',
    program: `void main() {
  final t = MyTurtle();
  t.drawSquare();
  t.size = <3-6>;
  t.drawSquare();
}

class MyTurtle {
  final Turtle t = Turtle(<0-3>, <0-3>);
  int size = 2;

  void drawSquare() {
    for (var i = 0; i < size * 4; i++) {
      if (i % size == size - 1) {
        t.turnRight();
      } else {
        t.forward();
      }
    }
  }
}`,
  },
  dartMakeClass4: {
    title: 'クラスを作ろう(3)',
    program: `void main() {
  final t = MyTurtle();
  t.moveForward();
  t.speed = 1;
  t.turnRight();
  t.moveForward();
}

class MyTurtle {
  final Turtle fast = Turtle(<0-3>, <0-3>);
  final Turtle slow = Turtle(5, <0-5>);
  int speed = 2;

  void moveForward() {
    for (var i = 0; i < speed; i++) {
      fast.forward();
      fast.forward();
      slow.forward();
    }
  }

  void turnRight() {
    fast.turnRight();
    slow.turnRight();
  }
}`,
  },
  dartMakeClass5: {
    title: 'クラスを作ろう(4)',
    program: `void main() {
  final t = MyTurtle();
  t.operate();
  t.operation = 'LFFRF';
  t.operate();
}

class MyTurtle {
  final Turtle t = Turtle(<0-5>, <0-3>);
  String operation = 'FFRF';

  void operate() {
    for (var i = 0; i < operation.length; i++) {
      switch (operation[i]) {
        case 'F':
          t.forward();
        case 'R':
          t.turnRight();
        case 'L':
          t.turnLeft();
      }
    }
  }
}`,
  },
  dartMakeClass6: {
    title: 'クラスを作ろう(5)',
    program: `void main() {
  final t = MyTurtle();
  t.turnRight();
  t.moveForward();
  t.turnLeft();
  t.moveForward();
  t.moveForward();
}

class MyTurtle {
  final Turtle t = Turtle(<0-5>, <0-2>);
  int speed = 1;

  void moveForward() {
    for (var i = 0; i < speed; i++) {
      t.forward();
    }
    speed++;
  }

  void turnRight() {
    t.turnRight();
  }

  void turnLeft() {
    t.turnLeft();
  }
}`,
  },
  dartConstructor1: {
    title: 'コンストラクタ(1)',
    program: `void main() {
  final t = MyTurtle(<0-7>, <0-3>, <1-4>);
  t.moveForward();
  t.speed = 1;
  t.moveForward();
}

class MyTurtle {
  final Turtle t;
  int speed;

  // this.speed は、受け取った値をそのまま speed に入れる書き方。
  // : の後には、本体の前に行うフィールドの初期化を書く。
  MyTurtle(int x, int y, this.speed) : t = Turtle(x, y);

  void moveForward() {
    for (var i = 0; i < speed; i++) {
      t.forward();
    }
  }
}`,
  },
  dartConstructor3: {
    title: 'コンストラクタ(2)',
    program: `void main() {
  final t = MyTurtle(<0-5>, <2-4>);
  t.moveForward();
  t.turnRight();
  t.moveForward();
}

class MyTurtle {
  final Turtle t;
  int speed;

  MyTurtle(int x, this.speed) : t = Turtle(x, 0) {
    t.forward();
    t.turnRight();
    speed--;
  }

  void moveForward() {
    for (var i = 0; i < speed; i++) {
      t.forward();
    }
    speed--;
  }

  void turnRight() {
    t.turnRight();
  }
}`,
  },
  dartConstructor4: {
    title: 'コンストラクタ(3)',
    program: `void main() {
  final t1 = Turtle(<0-3>, 0);
  final t2 = Turtle(<3-5>, <3-5>);
  final mover = TurtleMover(t1);
  mover.moveSquare(3);
  mover.t = t2;
  mover.moveSquare(3);
}

class TurtleMover {
  Turtle t;

  TurtleMover(this.t);

  void moveSquare(int size) {
    for (var i = 0; i < size * 4; i++) {
      if (i % size == size - 1) {
        t.turnRight();
      } else {
        t.forward();
      }
    }
  }
}`,
  },
  dartNamedConstructor: {
    title: 'コンストラクタ(4)',
    program: `void main() {
  final slow = MyTurtle(<0-3>, <0-5>);
  final fast = MyTurtle.fast(<3-7>, <0-4>);
  slow.moveForward();
  fast.moveForward();
}

class MyTurtle {
  final Turtle t;
  final int speed;

  MyTurtle(int x, int y) : t = Turtle(x, y), speed = 1;

  // クラス名の後に名前を付けると、コンストラクタをいくつも作れる。
  MyTurtle.fast(int x, int y) : t = Turtle(x, y), speed = 3;

  void moveForward() {
    for (var i = 0; i < speed; i++) {
      t.forward();
    }
  }
}`,
  },
  dartChallengeII2ConsumeMoves: {
    title: '使うたびに減る残り回数',
    program: `void main() {
  final b = Budget(2);
  b.use();
  b.t.turnRight();
  b.use();
  b.use();
  b.t.turnLeft();
  b.t.backward();
}

class Budget {
  final Turtle t = Turtle(<0-6>, <0-6>);
  int remaining;

  Budget(this.remaining);

  void use() {
    if (remaining > 0) {
      t.forward();
      remaining--;
    }
  }
}`,
    generation: generation.objects,
  },
  dartChallengeII2IndependentCounters: {
    title: 'それぞれが持つ呼び出し回数',
    program: `void main() {
  final a = Counter(<0-2>);
  final b = Counter(<4-7>);
  a.tick();
  b.tick();
  a.tick();
  a.tick();
  b.t.turnRight();
}

class Counter {
  final Turtle t;
  int count = 0;

  Counter(int x) : t = Turtle(x, <0-6>);

  void tick() {
    count++;
    if (count == 2) {
      t.turnRight();
    }
    t.forward();
  }
}`,
    generation: generation.objects,
  },
  dartChallengeII2FieldParameter: {
    title: '引数とフィールドに同じ名前',
    program: `void main() {
  final m = Memory(1);
  m.store(2);
  m.t.turnRight();
  m.store(0);
  m.t.turnLeft();
  m.store(1);
  m.t.backward();
}

class Memory {
  final Turtle t = Turtle(<0-6>, <0-5>);
  int size;

  Memory(this.size);

  void store(int size) {
    size += this.size;
    this.size = size - 1;
    if (size > 1) {
      t.forward();
    }
  }
}`,
    generation: generation.objects,
  },
  dartChallengeII2StoredPartner: {
    title: '渡された亀を覚えておく',
    program: `void main() {
  final t = Turtle(<1-5>, <1-6>);
  final p = Partner(t);
  t.forward();
  p.corner();
  t.backward();
  p.corner();
  t.turnLeft();
  t.forward();
}

class Partner {
  final Turtle partner;

  Partner(this.partner);

  void corner() {
    partner.turnRight();
    partner.forward();
    partner.turnLeft();
  }
}`,
    generation: generation.objects,
  },
  dartChallengeII2DelayedRequest: {
    title: '前の要求を次の呼び出しで使う',
    program: `void main() {
  final d = Delayed();
  d.request(1);
  d.t.turnRight();
  d.request(0);
  d.t.turnRight();
  d.request(2);
  d.request(0);
  d.t.turnLeft();
  d.t.forward();
}

class Delayed {
  final Turtle t = Turtle(<0-5>, <1-7>);
  int previous = 0;

  void request(int next) {
    if (previous > 0) {
      t.forward();
    }
    previous = next;
  }
}`,
    generation: generation.objects,
  },
  dartChallengeII2PairedFields: {
    title: 'スイッチの付いた亀',
    program: `void main() {
  final signal = Signal();
  signal.act();
  signal.turn = true;
  signal.act();
  signal.turn = false;
  signal.act();
  signal.t.backward();
}

class Signal {
  final Turtle t = Turtle(<0-5>, <0-6>);
  bool turn = false;

  void act() {
    if (turn) {
      t.turnRight();
    }
    t.forward();
  }
}`,
    generation: generation.objects,
  },
  dartChallengeII2ComposedAction: {
    title: '二つのメソッドが同じ数を使う',
    program: `void main() {
  final p = PairAction();
  p.run();
  p.run();
  p.t.backward();
  p.t.turnLeft();
}

class PairAction {
  final Turtle t = Turtle(<0-5>, <0-5>);
  int count = 0;

  void run() {
    mark();
    choose();
  }

  void mark() {
    count++;
    t.forward();
  }

  void choose() {
    if (count == 1) {
      t.turnRight();
    } else {
      t.turnLeft();
    }
    t.forward();
  }
}`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
