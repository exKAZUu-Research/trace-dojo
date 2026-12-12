import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  staticMethod1: {
    title: '静的メソッド(1)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(1, 1);
    Controller.moveTwoSteps(t1);
    Turtle t2 = new Turtle(3, 3);
    Controller.moveTwoSteps(t2);
  }
}

class Controller {
  static void moveTwoSteps(Turtle t) {
    t.前に進む();
    t.前に進む();
  }
}`,
  },
  staticMethod2: {
    title: '静的メソッド(2)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(1, 1);
    Turtle t2 = new Turtle(3, 3);
    Controller.moveTwoSteps(t1);
    Controller.moveTwoSteps(t2);
    t1.前に進む();
  }
}

class Controller {
  static void moveTwoSteps(Turtle t) {
    t.前に進む();
    t.前に進む();
  }
}`,
  },
  staticMethod3: {
    title: '静的メソッド(3)',
    program: `public class Main {
    public static void main(String[] args) {
    Turtle t1 = new Turtle(0, 0);
    Controller.moveThreeSteps(t1);
    Turtle t2 = new Turtle(3, 0);
    Turtle t3 = new Turtle(6, 0);
    Controller.moveThreeSteps(t2);
    Controller.moveThreeSteps(t3);
  }
}

class Controller {
  static void moveThreeSteps(Turtle t) {
    t.前に進む();
    t.前に進む();
    t.前に進む();
  }
}`,
  },
  staticMethod4: {
    title: '静的メソッド(4)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(0, 0);
    Turtle t2 = new Turtle(1, 1);
    Controller.drawSquare(t1, 4);
    Turtle t3 = new Turtle(2, 2);
    Controller.drawSquare(t2, 3);
    Controller.drawSquare(t3, 2);
  }
}

class Controller {
  static void drawSquare(Turtle t, int size) {
    for (int i = 0; i < 4; i++) {
      Controller.drawLine(t, size - 1);
      t.右を向く();
    }
  }
  static void drawLine(Turtle t, int n) {
    for (int i = 0; i < n; i++)
      t.前に進む();
  }
}`,
  },
  staticField1: {
    title: '静的フィールド(1)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(1, 1);
    Controller.moveTwoSteps(t1);
    Turtle t2 = new Turtle(3, 3);
    Controller.moveTwoSteps(t2);
    int count = Controller.stepCount;
  }
}

class Controller {
  static int stepCount;

  static void moveTwoSteps(Turtle t) {
    t.前に進む();
    stepCount++;
    t.前に進む();
    stepCount++;
  }
}`,
  },
  staticField2: {
    title: '静的フィールド(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t1 = new MyTurtle();
    t1.moveForward();
    Settings.speed = 2;
    MyTurtle t2 = new MyTurtle();
    t1.moveForward();
    t2.moveForward();
  }
}

class Settings {
  static public int speed = 3;
}

class MyTurtle {
  private Turtle t = new Turtle();

  void moveForward() {
    for (int i = 0; i < Settings.speed; i++) {
      this.t.前に進む();
    }
  }
}`,
  },
  staticField3: {
    title: '静的フィールド(3)',
    program: `public class Main {
  public static void main(String[] args) {
    LineTurtle t1 = new LineTurtle();
    SquareTurtle t2 = new SquareTurtle();
    t1.drawLine();
    t2.drawSquare();
    Settings.speed = 3;
    t1.drawLine();
  }
}
class Settings {
  static public int speed = 2;
}
class LineTurtle {
  private Turtle t = new Turtle(0, 0);
  void drawLine() {
    for (int i = 0; i < Settings.speed; i++)
      t.前に進む();
  }
}
class SquareTurtle {
  private Turtle t = new Turtle(1, 1);
  void drawSquare() {
    for (int i = 0; i < 4; i++) {
      for (int j = 0; j < Settings.speed; j++)
        t.前に進む();
      t.右を向く();
    }
  }
}`,
  },
  staticField4: {
    title: '静的フィールド(4)',
    program: `public class Main {
  public static void main(String[] args) {
    AcceleratedTurtle t1 = new AcceleratedTurtle();
    SquareTurtle t2 = new SquareTurtle();
    t1.drawLine();
    t2.drawSquare();
    Settings.speed = 2;
    t1.drawLine();
  }
}
class Settings {
  static public int speed = 2;
}
class AcceleratedTurtle {
  private Turtle t = new Turtle(0, 0);
  void drawLine() {
    for (int i = 0; i < Settings.speed; i++)
      t.前に進む();
    Settings.speed++;
  }
}
class SquareTurtle {
  private Turtle t = new Turtle(1, 1);
  void drawSquare() {
    for (int i = 0; i < 4; i++) {
      for (int j = 0; j < Settings.speed; j++)
        t.前に進む();
      t.右を向く();
    }
  }
}`,
  },
  staticField5: {
    title: '静的フィールド(5)',
    program: `public class Main {
  public static void main(String[] args) {
    SlowTurtle t1 = new SlowTurtle();
    FastTurtle t2 = new FastTurtle();
    t1.moveForward();
    t2.moveForward();
    Settings.additionalSpeed++;
    t1.moveForward();
    t2.moveForward();
  }
}
class Settings {
  static public int additionalSpeed = 0;
}
class SlowTurtle {
  private Turtle t = new Turtle(0, 0);
  private int base = 1;
  void moveForward() {
    for (int i = 0; i < this.base + Settings.additionalSpeed; i++)
      t.前に進む();
  }
}
class FastTurtle {
  private Turtle t = new Turtle(6, 0);
  private int base = 2;
  void moveForward() {
    for (int i = 0; i < this.base + Settings.additionalSpeed; i++)
      t.前に進む();
  }
}`,
  },
  staticField6: {
    title: '静的フィールド(6)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t1 = new MyTurtle(0, 0);
    MyTurtle t2 = new MyTurtle(3, 0);
    t1.moveForward();
    t2.moveForward();
    t1.base++;
    Settings.additionalSpeed++;
    t1.moveForward();
    t2.moveForward();
  }
}
class Settings {
  static public int additionalSpeed = 0;
}
class MyTurtle {
  private Turtle turtle;
  public int base;

  MyTurtle(int x, int y) {
    this.turtle = new Turtle(x, y);
    this.base = 1;
  }
  void moveForward() {
    for (int i = 0; i < this.base + Settings.additionalSpeed; i++)
      this.turtle.前に進む();
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner2L4StaticCall',
    '静的メソッド',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    int x = Coordinate.next(${variant});
    Turtle t = new Turtle(x, 0);
  }
}
class Coordinate {
  static int next(int value) {
    return value + 1;
  }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L4StaticField',
    '静的フィールド',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Settings.value = ${variant};
    int x = Settings.value;
    Turtle t = new Turtle(x, 0);
  }
}
class Settings {
  static int value = 0;
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L4SharedField',
    '共有される値',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Settings a = new Settings();
    Settings b = new Settings();
    a.value = ${variant};
    int x = b.value;
    Turtle t = new Turtle(x, 0);
  }
}
class Settings {
  static int value = 0;
}
`
  ),

  challengeII4ConstructionTotal: {
    generation: generation.modifiers,
    title: '作った後で共有の個数を読む',
    program: `public class Main {
  public static void main(String[] args) {
    Shared a = new Shared(2);
    a.mark();
    Shared b = new Shared(4);
    a.mark();
    b.mark();
    b.t.左を向く();
    b.t.前に進む();
  }
}
class Shared {
  Turtle t;
  static int total = 0;
  Shared(int x) {
    this.t = new Turtle(x, 2);
    Shared.total++;
  }

  void mark() {
    if (Shared.total == 2) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII4CommonBudget: {
    generation: generation.modifiers,
    title: '二つのインスタンスで残りを分ける',
    program: `public class Main {
  public static void main(String[] args) {
    Shared a = new Shared(2);
    Shared b = new Shared(4);
    a.use();
    b.use();
    a.use();
    b.use();
  }
}
class Shared {
  Turtle t;
  static int left = 3;
  Shared(int x) {
    this.t = new Turtle(x, 2);
    this.t.右を向く();
  }

  void use() {
    if (Shared.left > 0) {
      this.t.前に進む();
      Shared.left--;
    }
    this.t.左を向く();
  }

}`,
  },
  challengeII4DefaultSnapshot: {
    generation: generation.modifiers,
    title: '共有の初期値をコピーした時点',
    program: `public class Main {
  public static void main(String[] args) {
    Shared a = new Shared(2);
    Shared.defaultMode = 2;
    Shared b = new Shared(4);
    a.move();
    b.move();
    a.move();
  }
}
class Shared {
  Turtle t;
  static int defaultMode = 1;
  int mode;
  Shared(int x) {
    this.t = new Turtle(x, 2);
    this.mode = Shared.defaultMode;
  }

  void move() {
    if (this.mode == 1) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII4ResetShared: {
    generation: generation.modifiers,
    title: '共有カウンタをリセットする',
    program: `public class Main {
  public static void main(String[] args) {
    Shared a = new Shared(2);
    Shared b = new Shared(4);
    a.act();
    b.act();
    Shared.reset();
    b.act();
  }
}
class Shared {
  Turtle t;
  static int count = 0;
  Shared(int x) {
    this.t = new Turtle(x, 2);
    this.t.右を向く();
  }

  static void reset() {
    Shared.count = 0;
  }
  void act() {
    Shared.count++;
    if (Shared.count == 1) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII4PairUtility: {
    generation: generation.modifiers,
    title: '二つの亀を静的メソッドへ渡す',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(2, 2);
    Turtle b = new Turtle(4, 2);
    Utility.cross(a, b);
    a.前に進む();
    b.後に戻る();
    Utility.cross(b, a);
  }
}
class Utility {
  static void cross(Turtle first, Turtle second) {
    first.右を向く();
    second.左を向く();
    first.前に進む();
    second.前に進む();
  }
}`,
  },
  challengeII4SharedMode: {
    generation: generation.modifiers,
    title: '一方が変えたモードをもう一方で使う',
    program: `public class Main {
  public static void main(String[] args) {
    Shared a = new Shared(2);
    Shared b = new Shared(4);
    a.move();
    a.flip();
    b.move();
    b.flip();
    a.move();
  }
}
class Shared {
  Turtle t;
  static boolean right = true;
  Shared(int x) {
    this.t = new Turtle(x, 2);
    this.t.前に進む();
  }

  void flip() {
    Shared.right = !Shared.right;
  }
  void move() {
    if (Shared.right) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII4LocalAndGlobal: {
    generation: generation.modifiers,
    title: '個別の回数と全体の回数',
    program: `public class Main {
  public static void main(String[] args) {
    Shared a = new Shared(2);
    Shared b = new Shared(4);
    a.act();
    b.act();
    a.act();
  }
}
class Shared {
  Turtle t;
  static int total = 0;
  int own;
  Shared(int x) {
    this.t = new Turtle(x, 2);
    this.own = 0;
  }

  void act() {
    this.own++;
    Shared.total++;
    if (this.own == Shared.total) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII4OffsetReturn: {
    generation: generation.modifiers,
    title: '共有の差分を使った静的計算',
    program: `public class Main {
  public static void main(String[] args) {
    int first = Offset.position(1);
    Turtle a = new Turtle(first, 2);
    Offset.shift = 2;
    int second = Offset.position(1);
    Turtle b = new Turtle(second, 2);
    a.前に進む();
    b.右を向く();
    b.前に進む();
    a.左を向く();
    a.前に進む();
    b.左を向く();
    b.前に進む();
  }
}
class Offset {
  static int shift = 1;
  static int position(int origin) {
    return origin + Offset.shift;
  }
}`,
  },
  challengeII4IssuedNumber: {
    generation: generation.modifiers,
    title: '生成順の番号をインスタンスへ保存',
    program: `public class Main {
  public static void main(String[] args) {
    Shared a = new Shared(2);
    Shared b = new Shared(4);
    a.mark();
    b.mark();
    a.mark();
  }
}
class Shared {
  Turtle t;
  static int sequence = 0;
  int number;
  Shared(int x) {
    this.t = new Turtle(x, 2);
    this.number = Shared.sequence;
    Shared.sequence++;
  }

  void mark() {
    if (this.number == 0) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII4ReadTiming: {
    generation: generation.modifiers,
    title: '静的な値を保存してから更新',
    program: `public class Main {
  public static void main(String[] args) {
    Shared a = new Shared(2);
    Shared b = new Shared(4);
    int saved = Shared.count;
    Shared.increment();
    a.compare(saved);
    b.compare(Shared.count);
    Shared.increment();
    b.compare(saved);
  }
}
class Shared {
  Turtle t;
  static int count = 1;
  Shared(int x) {
    this.t = new Turtle(x, 2);
    this.t.右を向く();
  }

  static void increment() {
    Shared.count++;
  }
  void compare(int old) {
    if (old < Shared.count) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }

}`,
  },
} as const;
