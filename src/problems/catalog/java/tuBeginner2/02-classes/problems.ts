import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  makeClass1: {
    title: 'クラスを作ろう(1)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.moveForward();
    t.speed = 1;
    t.moveForward();
  }
}

class MyTurtle {
  Turtle t = new Turtle();
  int speed = 2;

  void moveForward() {
    for (int i = 0; i < this.speed; i++) {
      this.t.前に進む();
    }
  }
}`,
  },
  makeClass2: {
    title: 'クラスを作ろう(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.moveDiagonally();
    t.speed = 2;
    t.moveDiagonally();
  }
}

class MyTurtle {
  Turtle t = new Turtle();
  int speed = 1;

  void moveDiagonally() {
    for (int i = 0; i < this.speed; i++) {
      this.t.前に進む();
      this.t.右を向く();
      this.t.前に進む();
      this.t.左を向く();
    }
  }
}`,
  },
  makeClass3: {
    title: 'クラスを作ろう(3)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.drawSquare();
    t.size = 4;
    t.drawSquare();
  }
}

class MyTurtle {
  Turtle t = new Turtle();
  int size = 2;

  void drawSquare() {
    for (int i = 0; i < this.size * 4; i++) {
      if (i % this.size == this.size - 1) {
        this.t.右を向く();
      } else {
        this.t.前に進む();
      }
    }
  }
}`,
  },
  makeClass4: {
    title: 'クラスを作ろう(4)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.moveForward();
    t.speed = 1;
    t.turnRight();
    t.moveForward();
  }
}
class MyTurtle {
  Turtle fast = new Turtle(1, 1);
  Turtle slow = new Turtle(5, 1);
  int speed = 2;

  void moveForward() {
    for (int i = 0; i < this.speed; i++) {
      this.fast.前に進む();
      this.fast.前に進む();
      this.slow.前に進む();
    }
  }
  void turnRight() {
    this.fast.右を向く();
    this.slow.右を向く();
  }
}`,
  },
  makeClass5: {
    title: 'クラスを作ろう(5)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.operate();
    t.operation = "LFFRFF";
    t.operate();
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  String operation = "FFRFF";

  void operate() {
    for (int i = 0; i < this.operation.length(); i++) {
      switch (this.operation.charAt(i)) {
        case 'F':
          this.t.前に進む(); break;
        case 'R':
          this.t.右を向く(); break;
        case 'L':
          this.t.左を向く(); break;
      }
    }
  }
}`,
  },
  makeClass6: {
    title: 'クラスを作ろう(6)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.turnRight();
    t.moveForward();
    t.turnLeft();
    t.moveForward();
    t.moveForward();
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  int speed = 1;
  void moveForward() {
    for (int i = 0; i < this.speed; i++)
      this.t.前に進む();
    speed++;
  }
  void turnRight() {
    this.t.右を向く();
  }
  void turnLeft() {
    this.t.左を向く();
  }
}`,
  },
  constructor1: {
    title: 'コンストラクタ(1)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle(0, 1, 2);
    t.moveForward();
    t.speed = 1;
    t.moveForward();
  }
}

class MyTurtle {
  Turtle t;
  int speed;

  MyTurtle(int x, int y, int speed) {
    this.t = new Turtle(x, y);
    this.speed = speed;
  }
  void moveForward() {
    for (int i = 0; i < this.speed; i++) {
      this.t.前に進む();
    }
  }
}`,
  },
  constructor2: {
    title: 'コンストラクタ(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle(1, 1, "FRFLFFF");
    t.operate();
  }
}
class MyTurtle {
  Turtle t;
  String operation;

  MyTurtle(int x, int y, String operation) {
    this.t = new Turtle(x, y);
    this.operation = operation;
  }
  void operate() {
    for (int i = 0; i < this.operation.length(); i++) {
      switch (this.operation.charAt(i)) {
      case 'F':
        this.t.前に進む(); break;
      case 'R':
        this.t.右を向く(); break;
      case 'L':
        this.t.左を向く(); break;
      }
    }
  }
}`,
  },
  constructor3: {
    title: 'コンストラクタ(3)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle(2);
    t.moveForward();
    t.turnRight();
    t.moveForward();
    t.moveForward();
    t.turnLeft();
  }
}
class MyTurtle {
  Turtle t;
  int speed;

  MyTurtle(int speed) {
    this.t = new Turtle();
    this.speed = speed;
  }
  void moveForward() {
    for (int i = 0; i < this.speed; i++)
      this.t.前に進む();
    this.speed--;
  }
  void turnRight() {
    this.t.右を向く();
  }
  void turnLeft() {
    this.t.左を向く();
  }
}`,
  },
  constructor4: {
    title: 'コンストラクタ(4)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(3, 4);
    Turtle t2 = new Turtle(0, 0);
    TurtleMover mover = new TurtleMover(t1);
    mover.moveSquare(3);
    mover.t = new Turtle(3, 1);
    mover.moveSquare(3);
    mover.t = t2; // ガベージコレクションで亀が消えることとする。
    mover.moveSquare(2);
  }
}
class TurtleMover {
  Turtle t;

  TurtleMover(Turtle t) {
    this.t = t;
  }
  void moveSquare(int size) {
    for (int i = 0; i < size * 4; i++) {
      if (i % size == size - 1) {
        this.t.右を向く();
      } else {
        this.t.前に進む();
      }
    }
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner2L2FieldRead',
    'フィールドの値',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Box b = new Box();
    int x = b.value;
    Turtle t = new Turtle(x, 0);
  }
}
class Box {
  int value = ${variant};
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L2InstanceMethod',
    'メソッドの呼び出し',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Box b = new Box();
    b.increase();
    int x = b.value;
    Turtle t = new Turtle(x, 0);
  }
}
class Box {
  int value = ${variant};
  void increase() {
    this.value++;
  }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L2ConstructorField',
    'コンストラクタの値',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Box b = new Box(${variant});
    int x = b.value;
    Turtle t = new Turtle(x, 0);
  }
}
class Box {
  int value;
  Box(int value) {
    this.value = value;
  }
}
`
  ),

  challengeII2ConsumeMoves: {
    generation: generation.objects,
    title: '残り回数を使うたびに減らす',
    program: `public class Main {
  public static void main(String[] args) {
    Budget b = new Budget(2);
    b.use();
    b.t.右を向く();
    b.use();
    b.use();
    b.t.左を向く();
    b.t.後に戻る();
  }
}
class Budget {
  Turtle t;
  int remaining;
  Budget(int amount) {
    this.t = new Turtle(2, 2);
    this.remaining = amount;
  }
  void use() {
    if (this.remaining > 0) {
      this.t.前に進む();
      this.remaining--;
    }
  }
}`,
  },
  challengeII2OrientedStart: {
    generation: generation.objects,
    title: 'コンストラクタが決める向き',
    program: `public class Main {
  public static void main(String[] args) {
    Compass c = new Compass(2, 2);
    c.advance();
    c.t.左を向く();
    c.advance();
    c.t.後に戻る();
    c.advance();
  }
}
class Compass {
  Turtle t;
  Compass(int x, int y) {
    this.t = new Turtle(x, y);
    this.t.右を向く();
    this.t.前に進む();
  }
  void advance() {
    this.t.前に進む();
    this.t.左を向く();
  }
}`,
  },
  challengeII2IndependentCounters: {
    generation: generation.objects,
    title: 'それぞれが持つ呼び出し回数',
    program: `public class Main {
  public static void main(String[] args) {
    Counter a = new Counter(2);
    Counter b = new Counter(4);
    a.tick();
    b.tick();
    a.tick();
    a.tick();
    b.t.右を向く();
  }
}
class Counter {
  Turtle t;
  int count;
  Counter(int x) {
    this.t = new Turtle(x, 2);
    this.count = 0;
  }
  void tick() {
    this.count++;
    if (this.count == 2) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}`,
  },
  challengeII2FieldParameter: {
    generation: generation.objects,
    title: '引数とフィールドに同じ名前',
    program: `public class Main {
  public static void main(String[] args) {
    Memory m = new Memory(1);
    m.store(2);
    m.t.右を向く();
    m.store(0);
    m.t.左を向く();
    m.store(1);
    m.t.後に戻る();
  }
}
class Memory {
  Turtle t;
  int size;
  Memory(int size) {
    this.t = new Turtle(2, 2);
    this.size = size;
  }
  void store(int size) {
    size += this.size;
    this.size = size - 1;
    if (size > 1) {
      this.t.前に進む();
    }
  }
}`,
  },
  challengeII2StoredPartner: {
    generation: generation.objects,
    title: '渡された亀をフィールドに保存',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle(2, 2);
    Partner p = new Partner(t);
    t.前に進む();
    p.corner();
    t.後に戻る();
    p.corner();
    t.左を向く();
    t.前に進む();
  }
}
class Partner {
  Turtle partner;
  Partner(Turtle source) {
    this.partner = source;
  }
  void corner() {
    this.partner.右を向く();
    this.partner.前に進む();
    this.partner.左を向く();
  }
}`,
  },
  challengeII2DelayedRequest: {
    generation: generation.objects,
    title: '前の要求を次の呼び出しで使う',
    program: `public class Main {
  public static void main(String[] args) {
    Delayed d = new Delayed();
    d.request(1);
    d.t.右を向く();
    d.request(0);
    d.t.右を向く();
    d.request(2);
    d.request(0);
    d.t.左を向く();
    d.t.前に進む();
  }
}
class Delayed {
  Turtle t;
  int previous;
  Delayed() {
    this.t = new Turtle(2, 2);
    this.previous = 0;
  }
  void request(int next) {
    if (this.previous > 0) {
      this.t.前に進む();
    }
    this.previous = next;
  }
}`,
  },
  challengeII2PairedFields: {
    generation: generation.objects,
    title: '進む回数と曲がる条件',
    program: `public class Main {
  public static void main(String[] args) {
    Signal signal = new Signal();
    signal.act();
    signal.turn = true;
    signal.act();
    signal.turn = false;
    signal.act();
    signal.t.後に戻る();
  }
}
class Signal {
  Turtle t;
  boolean turn;
  int count;
  Signal() {
    this.t = new Turtle(2, 2);
    this.turn = false;
    this.count = 0;
  }
  void act() {
    if (this.turn) {
      this.t.右を向く();
    }
    this.t.前に進む();
    this.count++;
  }
}`,
  },
  challengeII2DerivedAllowance: {
    generation: generation.objects,
    title: '二つの引数から残り回数を計算',
    program: `public class Main {
  public static void main(String[] args) {
    Allowance a = new Allowance(3, 1);
    a.step();
    a.t.右を向く();
    a.step();
    a.step();
    a.t.左を向く();
    a.t.後に戻る();
  }
}
class Allowance {
  Turtle t;
  int left;
  Allowance(int total, int used) {
    this.t = new Turtle(2, 2);
    this.left = total - used;
  }
  void step() {
    if (this.left > 0) {
      this.left--;
      this.t.前に進む();
    }
  }
}`,
  },
  challengeII2ReplaceField: {
    generation: generation.objects,
    title: '途中で亀のフィールドを交換',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(2, 2);
    Turtle b = new Turtle(4, 2);
    Holder h = new Holder(a);
    h.stroke();
    h.t = b;
    h.stroke();
    a.左を向く();
    a.前に進む();
    h.stroke();
  }
}
class Holder {
  Turtle t;
  Holder(Turtle initial) {
    this.t = initial;
  }
  void stroke() {
    this.t.前に進む();
    this.t.右を向く();
  }
}`,
  },
  challengeII2ComposedAction: {
    generation: generation.objects,
    title: '二つのメソッドが同じ数を使う',
    program: `public class Main {
  public static void main(String[] args) {
    PairAction p = new PairAction();
    p.run();
    p.run();
    p.t.後に戻る();
    p.t.左を向く();
  }
}
class PairAction {
  Turtle t;
  int count;
  PairAction() {
    this.t = new Turtle(2, 2);
    this.count = 0;
  }
  void run() {
    this.mark();
    this.choose();
  }
  void mark() {
    this.count++;
    this.t.前に進む();
  }
  void choose() {
    if (this.count == 1) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}`,
  },
} as const;
