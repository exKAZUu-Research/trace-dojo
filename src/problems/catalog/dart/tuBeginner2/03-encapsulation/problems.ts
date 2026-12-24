import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartEncapsulation: {
    title: 'カプセル化(1)',
    program: `void main() {
  final t = MyTurtle();
  t.moveForward();
  t.changeSpeed(<1-5>);
  t.moveForward();
}

// 名前を _ で始めると、このファイルの中だけで使うものという意味になる。
class MyTurtle {
  final Turtle _t = Turtle(<0-7>, 0);
  int _speed = 2;

  void moveForward() {
    for (var i = 0; i < _speed; i++) {
      _t.forward();
    }
  }

  void changeSpeed(int speed) {
    _speed = speed;
  }
}`,
  },
  dartEncapsulationMethod: {
    title: 'カプセル化(2)',
    program: `void main() {
  final t = StairTurtle();
  t.climb(<1-4>);
}

class StairTurtle {
  final Turtle _t = Turtle(<0-4>, <0-4>);

  void climb(int count) {
    for (var i = 0; i < count; i++) {
      _step();
    }
  }

  // _step は、climb から呼び出すための補助のメソッド。
  void _step() {
    _t.forward();
    _t.turnRight();
    _t.forward();
    _t.turnLeft();
  }
}`,
  },
  dartWithoutEncapsulation: {
    title: 'カプセル化なし(1)',
    program: `void main() {
  final t = Turtle(<0-3>, <0-3>);
  drawSquare(t, 2);
  drawSquare(t, <3-5>);
}

void drawSquare(Turtle t, int size) {
  for (var i = 0; i < 4; i++) {
    for (var j = 0; j < size - 1; j++) {
      t.forward();
    }
    t.turnRight();
  }
}`,
  },
  dartWithoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `void main() {
  final t = Turtle(<0-3>, <0-3>);
  drawCurve(t, <2-4>);
}

void drawCurve(Turtle t, int speed) {
  drawLine(t, speed);
  t.turnRight();
  drawLine(t, speed);
}

void drawLine(Turtle t, int speed) {
  for (var i = 0; i < speed; i++) {
    t.forward();
  }
}`,
  },
  dartWithEncapsulation: {
    title: 'カプセル化あり(1)',
    program: `void main() {
  final t = SquareTurtle(<0-3>, <0-3>);
  t.draw(2);
  t.draw(<3-5>);
}

class SquareTurtle {
  final Turtle _t;

  SquareTurtle(int x, int y) : _t = Turtle(x, y);

  void draw(int size) {
    for (var i = 0; i < 4; i++) {
      for (var j = 0; j < size - 1; j++) {
        _t.forward();
      }
      _t.turnRight();
    }
  }
}`,
  },
  dartWithEncapsulation3: {
    title: 'カプセル化あり(2)',
    program: `void main() {
  var t = MyTurtle(<0-3>, 0, <1-3>);
  t.moveForward();
  t.moveForward();
  // 以下ではガベージコレクションで亀が消えることとする。
  t = MyTurtle(<4-7>, 2, t.speed * 2);
  t.moveForward();
}

class MyTurtle {
  final Turtle _t;
  final int _speed;

  MyTurtle(int x, int y, this._speed) : _t = Turtle(x, y);

  // get を付けたメソッドは、t.speed のように () を付けずに呼び出す。
  int get speed => _speed;

  void moveForward() {
    for (var i = 0; i < _speed; i++) {
      _t.forward();
    }
  }
}`,
  },
  dartWithEncapsulation4: {
    title: 'カプセル化あり(3)',
    program: `void main() {
  final t = MyTurtle(<0-7>, 0, 2);
  t.moveForward();
  t.speed = t.speed * 3 ~/ 2;
  t.moveForward();
  t.speed = -1;
  t.moveForward();
  t.speed = 99;
  t.moveBackward();
}

class MyTurtle {
  final Turtle _t;
  int _speed;

  MyTurtle(int x, int y, this._speed) : _t = Turtle(x, y);

  int get speed => _speed;

  // set を付けたメソッドは、t.speed = 1 のように代入すると呼び出される。
  set speed(int value) {
    if (value < 0) {
      _speed = 0;
    } else if (value > 5) {
      _speed = 5;
    } else {
      _speed = value;
    }
  }

  void moveForward() {
    for (var i = 0; i < _speed; i++) {
      _t.forward();
    }
  }

  void moveBackward() {
    for (var i = 0; i < _speed; i++) {
      _t.backward();
    }
  }
}`,
  },
  dartWithEncapsulation5: {
    title: 'カプセル化あり(4)',
    program: `void main() {
  final t = MyTurtle(<0-7>, 0, 3);
  t.moveForward();
  t.changeSpeed(-2);
  t.moveForward();
  t.changeSpeed(<3-6>);
  t.moveForward();
}

class MyTurtle {
  final Turtle _t;
  int _speed;

  MyTurtle(int x, int y, this._speed) : _t = Turtle(x, y);

  void moveForward() {
    // _speed.abs() は、_speed の絶対値を返す。
    for (var i = 0; i < _speed.abs(); i++) {
      _t.forward();
    }
  }

  void changeSpeed(int speed) {
    if (_speed * speed < 0) {
      _t.turnRight();
      _t.turnRight();
    }
    _speed = speed;
  }
}`,
  },
  dartWithEncapsulation6: {
    title: 'カプセル化あり(5)',
    program: `void main() {
  final t = MyTurtle(<2-4>, <3-5>);
  t.moveForward();
  t.moveForward();
  t.teleport(<0-2>, <0-6>);
  t.moveForward();
  t.teleport(<5-7>, 6);
}

class MyTurtle {
  Turtle _t;

  MyTurtle(int x, int y) : _t = Turtle(x, y);

  void moveForward() {
    _t.forward();
  }

  void teleport(int x, int y) {
    // ガベージコレクションで元々の亀が消えることとする。
    _t = Turtle(x, y);
  }
}`,
  },
  dartChallengeII3RejectRequest: {
    title: '範囲外の代入を受け付けない',
    program: `void main() {
  final v = Vault();
  v.amount = 2;
  v.use();
  v.amount = 4;
  v.use();
  v.amount = 0;
  v.use();
  v.use();
}

class Vault {
  final Turtle _t = Turtle(<0-6>, <0-6>);
  int _amount = 1;

  set amount(int value) {
    if (value >= 0 && value <= 2) {
      _amount = value;
    }
  }

  void use() {
    if (_amount == 2) {
      _t.forward();
    }
    _t.turnRight();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII3ToggleMode: {
    title: '呼ぶたびに切り替わるモード',
    program: `void main() {
  final v = Vault();
  v.move();
  v.toggle();
  v.move();
  v.move();
  v.toggle();
  v.move();
}

class Vault {
  final Turtle _t = Turtle(<1-6>, <0-5>);
  bool _right = true;

  void toggle() {
    _right = !_right;
  }

  void move() {
    if (_right) {
      _t.turnRight();
    } else {
      _t.turnLeft();
    }
    _t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII3SavedGetter: {
    title: '読み取った値と今の値',
    program: `void main() {
  final v = Vault();
  final saved = v.count;
  v.increase();
  v.choose(saved);
  final current = v.count;
  v.choose(current);
  v.increase();
  v.choose(saved);
}

class Vault {
  final Turtle _t = Turtle(<0-5>, <0-4>);
  int _count = 1;

  int get count => _count;

  void increase() {
    _count++;
    _t.forward();
  }

  void choose(int saved) {
    if (saved < _count) {
      _t.turnRight();
    } else {
      _t.turnLeft();
    }
    _t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII3TransferCredit: {
    title: '取り出した値を後で戻す',
    program: `void main() {
  final v = Vault();
  final taken = v.withdraw();
  v.mark();
  v.deposit(taken);
  v.mark();
  v.mark();
}

class Vault {
  final Turtle _t = Turtle(<0-6>, <1-7>);
  int _credit = 2;

  int withdraw() {
    final old = _credit;
    _credit = 0;
    return old;
  }

  void deposit(int value) {
    _credit += value;
  }

  void mark() {
    if (_credit > 1) {
      _t.forward();
    }
    _t.turnRight();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII3ThresholdPulse: {
    title: '二回の要求で一度だけ動く',
    program: `void main() {
  final v = Vault();
  v.request();
  v.request();
  v.request();
  v.request();
}

class Vault {
  final Turtle _t = Turtle(<0-6>, <0-6>);
  int _pending = 0;

  void request() {
    _pending++;
    if (_pending == 2) {
      _t.forward();
      _t.turnRight();
      _pending = 0;
    }
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII3BoundedChanges: {
    title: '上限と下限のある増減',
    program: `void main() {
  final v = Vault();
  v.raise();
  v.raise();
  v.mark();
  v.lower();
  v.mark();
  v.raise();
  v.mark();
}

class Vault {
  final Turtle _t = Turtle(<0-5>, <1-7>);
  int _level = 1;

  void raise() {
    if (_level < 2) {
      _level++;
    }
  }

  void lower() {
    if (_level > 0) {
      _level--;
    }
  }

  void mark() {
    if (_level == 2) {
      _t.turnRight();
    }
    _t.forward();
  }
}`,
    generation: generation.modifiers,
  },
  dartChallengeII3ConsumeOldValue: {
    title: '古い値を返してから更新する',
    program: `void main() {
  final v = Vault();
  final first = v.take();
  v.mark(first);
  final second = v.take();
  v.mark(second);
  v.mark(second + 1);
}

class Vault {
  final Turtle _t = Turtle(<0-5>, <1-7>);
  int _next = 1;

  int take() {
    final old = _next;
    _next++;
    return old;
  }

  void mark(int value) {
    if (value == _next) {
      _t.turnLeft();
    } else {
      _t.turnRight();
    }
    _t.forward();
  }
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
