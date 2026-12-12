import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  inheritance1: {
    title: '継承(1)',
    program: `public class Main {
  public static void main(String[] args) {
    CurveTurtle t = new CurveTurtle();
    t.drawCurve();
  }
}
class MyTurtle {
  Turtle t = new Turtle();

  void drawLine() {
    this.t.前に進む();
    this.t.前に進む();
  }
}
class CurveTurtle extends MyTurtle {
  void drawCurve() {
    this.drawLine();
    this.t.右を向く();
    this.drawLine();
  }
}`,
  },
  inheritance2: {
    title: '継承(2)',
    program: `public class Main {
  public static void main(String[] args) {
    CurveTurtle t = new CurveTurtle(2);
    t.drawCurve();
  }
}
class MyTurtle {
  Turtle t;
  MyTurtle(int x, int y) {
    this.t = new Turtle(x, y);
  }
  void drawLine() {
    this.t.前に進む();
    this.t.前に進む();
  }
}
class CurveTurtle extends MyTurtle {
  CurveTurtle(int p) {
    super(p, p);
  }
  void drawCurve() {
    this.drawLine();
    this.t.右を向く();
    this.drawLine();
  }
}`,
  },
  inheritance3: {
    title: '継承(3)',
    program: `public class Main {
  public static void main(String[] args) {
    CurveTurtle t = new CurveTurtle(0);
    t.drawCurve();
    t.drawLine();
  }
}
class MyTurtle {
  Turtle t;
  MyTurtle(int x, int y) {
    this.t = new Turtle(x, y);
  }
  void drawLine() {
    this.t.前に進む();
    this.t.前に進む();
  }
}
class CurveTurtle extends MyTurtle {
  CurveTurtle(int p) {
    super(p + 1, p + 2);
  }
  void drawCurve() {
    this.drawLine();
    this.t.右を向く();
    this.drawLine();
  }
}`,
  },
  inheritance4: {
    title: '継承(4)',
    program: `public class Main {
  public static void main(String[] args) {
    SquareTurtle t = new SquareTurtle();
    t.drawSquare();
  }
}
class MyTurtle {
  Turtle t = new Turtle(0, 1);
  void drawLine() {
    this.t.前に進む();
    this.t.前に進む();
  }
}
class CurveTurtle extends MyTurtle {
  void drawCurve() {
    this.drawLine();
    this.t.右を向く();
    this.drawLine();
  }
}
class SquareTurtle extends CurveTurtle {
  void drawSquare() {
    this.drawCurve();
    this.t.右を向く();
    this.drawCurve();
  }
}`,
  },
  override1: {
    title: 'オーバーライド(1)',
    program: `public class Main {
  public static void main(String[] args) {
    FastTurtle t = new FastTurtle();
    t.drawLine();
  }
}
class MyTurtle {
  Turtle t = new Turtle();

  void drawLine() {
    for (int i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }
  int length() {
    return 2;
  }
}
class FastTurtle extends MyTurtle {
  @Override int length() {
    return 3;
  }
}`,
  },
  override2: {
    title: 'オーバーライド(2)',
    program: `public class Main {
  public static void main(String[] args) {
    SuperFastTurtle t = new SuperFastTurtle();
    t.drawLine();
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  void drawLine() {
    for (int i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }
  int length() {
    return 2;
  }
}
class FastTurtle extends MyTurtle {
  @Override int length() {
    // 親クラス (MyTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}
class SuperFastTurtle extends FastTurtle {
  @Override int length() {
    // 親クラス (FastTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}`,
  },
  override3: {
    title: 'オーバーライド(3)',
    program: `public class Main {
  public static void main(String[] args) {
    FastCurveTurtle t = new FastCurveTurtle();
    t.draw();
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  void draw() {
    for (int i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }
  int length() {
    return 2;
  }
}
class FastCurveTurtle extends MyTurtle {
  @Override void draw() {
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
    this.t.右を向く();
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
  }
  @Override int length() {
    // 親クラス (MyTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}`,
  },
  polymorphism1: {
    title: 'ポリモルフィズム(1)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle[] ts = {
      new MyTurtle(0, 0),
      new FastTurtle(1)
    };
    for (int i = 0; i < ts.length; i++) {
      ts[i].drawLine();
    }
  }
}
class MyTurtle {
  Turtle t;
  MyTurtle(int x, int y) {
    this.t = new Turtle(x, y);
  }
  void drawLine() {
    for (int i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }
  int length() { return 2; }
}
class FastTurtle extends MyTurtle {
  FastTurtle(int p) {
    super(p, p);
  }
  @Override int length() { return 3; }
}`,
  },
  polymorphism2: {
    title: 'ポリモルフィズム(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle[] ts = {
      new FastTurtle(3),
      new CurveTurtle(0)
    };
    for (int i = 0; i < ts.length; i++) {
      ts[i].draw();
    }
  }
}
class MyTurtle {
  Turtle t;
  MyTurtle(int x, int y) {
    this.t = new Turtle(x, y);
  }
  void draw() {
    for (int i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }
  int length() { return 2; }
}
class FastTurtle extends MyTurtle {
  FastTurtle(int p) {
    super(p, p);
  }
  @Override int length() { return 3; }
}
class CurveTurtle extends MyTurtle {
  CurveTurtle(int p) {
    super(p, p + 1);
  }
  @Override void draw() {
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
    this.t.右を向く();
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
  }
}`,
  },
  polymorphism3: {
    title: 'ポリモルフィズム(3)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle[] ts = {
      new MyTurtle(0, 0),
      new FastTurtle(3),
      new CurveTurtle(2)
    };
    for (int i = 0; i < ts.length; i++) {
      ts[i].draw();
      ts[i].t.右を向く();
      ts[i].draw();
    }
  }
}
class MyTurtle {
  Turtle t;
  MyTurtle(int x, int y) {
    this.t = new Turtle(x, y);
  }
  void draw() {
    for (int i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }
  int length() { return 2; }
}
class FastTurtle extends MyTurtle {
  FastTurtle(int p) {
    super(p, p);
  }
  @Override int length() { return 3; }
}
class CurveTurtle extends MyTurtle {
  CurveTurtle(int p) {
    super(p, p + 1);
  }
  @Override void draw() {
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
    this.t.右を向く();
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner2L5InheritedMethod',
    '継承したメソッド',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Child b = new Child();
    int x = b.getValue();
    Turtle t = new Turtle(x, 0);
  }
}
class Parent {
  int getValue() {
    return ${variant};
  }
}
class Child extends Parent { }
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L5OverrideMethod',
    '上書きしたメソッド',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Child b = new Child();
    int x = b.getValue();
    Turtle t = new Turtle(x, 0);
  }
}
class Parent {
  int getValue() {
    return 0;
  }
}
class Child extends Parent {
  @Override int getValue() {
    return ${variant};
  }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L5BaseReference',
    '基本クラスの参照',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Parent b = new Child();
    int x = b.getValue();
    Turtle t = new Turtle(x, 0);
  }
}
class Parent {
  int getValue() {
    return 0;
  }
}
class Child extends Parent {
  @Override int getValue() {
    return ${variant};
  }
}
`
  ),

  challengeII5ProtectedCounter: {
    generation: generation.modifiers,
    title: '継承した状態を子クラスから変える',
    program: `public class Main {
  public static void main(String[] args) {
    Boost b = new Boost();
    b.act();
    b.boost();
    b.act();
    b.act();
  }
}
class Base {
  protected Turtle t;
  protected int count;
  Base() {
    this.t = new Turtle(2, 2);
    this.count = 0;
  }
  void act() {
    this.count++;
    if (this.count > 2) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}
class Boost extends Base {
  void boost() {
    this.count += 2;
  }
}`,
  },
  challengeII5ReverseOrder: {
    generation: generation.modifiers,
    title: '移動と回転の順をオーバーライドする',
    program: `public class Main {
  public static void main(String[] args) {
    Base a = new Base();
    Base b = new Reverse();
    a.act();
    b.act();
    a.act();
    b.act();
  }
}
class Base {
  Turtle t;
  Base() {
    this.t = new Turtle(2, 2);
  }
  void act() {
    this.t.右を向く();
    this.t.前に進む();
  }
}
class Reverse extends Base {
  void act() {
    this.t.前に進む();
    this.t.右を向く();
  }
}`,
  },
  challengeII5SuperSuffix: {
    generation: generation.modifiers,
    title: '親の動作の後で一歩戻る',
    program: `public class Main {
  public static void main(String[] args) {
    Base a = new Returner();
    a.act();
    a.t.左を向く();
    a.act();
    a.t.前に進む();
  }
}
class Base {
  Turtle t;
  Base() {
    this.t = new Turtle(2, 2);
  }
  void act() {
    this.t.前に進む();
    this.t.右を向く();
    this.t.前に進む();
  }
}
class Returner extends Base {
  void act() {
    super.act();
    this.t.後に戻る();
  }
}`,
  },
  challengeII5ConstructorTransform: {
    generation: generation.modifiers,
    title: '親へ渡す値を子で変える',
    program: `public class Main {
  public static void main(String[] args) {
    Shifted a = new Shifted(1);
    a.act();
    a.act();
    a.t.左を向く();
    a.act();
  }
}
class Base {
  Turtle t;
  int mode;
  Base(int value) {
    this.t = new Turtle(2, 2);
    this.mode = value;
  }
  void act() {
    if (this.mode == 2) {
      this.t.右を向く();
    }
    this.t.前に進む();
    this.mode--;
  }
}
class Shifted extends Base {
  Shifted(int value) {
    super(value + 1);
    this.mode++;
  }
}`,
  },
  challengeII5TemplateDispatch: {
    generation: generation.modifiers,
    title: '親の組み合わせ動作から子を呼ぶ',
    program: `public class Main {
  public static void main(String[] args) {
    Base a = new Alternating();
    a.pair();
    a.pair();
  }
}
class Base {
  Turtle t;
  int count;
  Base() {
    this.t = new Turtle(2, 2);
    this.count = 0;
  }
  void unit() {
    this.t.前に進む();
  }
  void pair() {
    this.unit();
    this.unit();
  }
}
class Alternating extends Base {
  void unit() {
    this.count++;
    if (this.count % 2 == 0) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}`,
  },
  challengeII5ReboundBase: {
    generation: generation.modifiers,
    title: '同じ親型の名前で異なる子を呼ぶ',
    program: `public class Main {
  public static void main(String[] args) {
    Left a = new Left();
    Right b = new Right();
    Base selected = a;
    selected.act();
    selected = b;
    selected.act();
    selected = a;
    selected.act();
    b.act();
  }
}
class Base {
  Turtle t;
  Base() {
    this.t = new Turtle(2, 2);
  }
  void act() {
    this.t.前に進む();
  }
}
class Left extends Base {
  void act() {
    this.t.左を向く();
    this.t.前に進む();
  }
}
class Right extends Base {
  void act() {
    this.t.前に進む();
    this.t.右を向く();
  }
}`,
  },
  challengeII5ArrayDispatch: {
    generation: generation.modifiers,
    title: '配列から選んだ子の動作',
    program: `public class Main {
  public static void main(String[] args) {
    Base a = new Corner();
    Base b = new Retreat();
    Base[] choices = {b, a};
    Base first = choices[0];
    Base second = choices[1];
    first.act();
    second.act();
    first.act();
  }
}
class Base {
  Turtle t;
  Base() {
    this.t = new Turtle(3, 3);
  }
  void act() {
    this.t.前に進む();
  }
}
class Corner extends Base {
  void act() {
    this.t.右を向く();
    this.t.前に進む();
    this.t.左を向く();
  }
}
class Retreat extends Base {
  void act() {
    this.t.後に戻る();
    this.t.左を向く();
  }
}`,
  },
  challengeII5MixedHelpers: {
    generation: generation.modifiers,
    title: '継承する補助動作と上書きする補助動作',
    program: `public class Main {
  public static void main(String[] args) {
    Base a = new Changed();
    a.draw();
    a.draw();
    a.t.右を向く();
  }
}
class Base {
  Turtle t;
  Base() {
    this.t = new Turtle(2, 2);
  }
  void first() {
    this.t.前に進む();
    this.t.右を向く();
  }
  void second() {
    this.t.前に進む();
  }
  void draw() {
    this.first();
    this.second();
  }
}
class Changed extends Base {
  void second() {
    this.t.左を向く();
    this.t.前に進む();
  }
}`,
  },
  challengeII5SuperChain: {
    generation: generation.modifiers,
    title: '三段階のsuper呼び出し',
    program: `public class Main {
  public static void main(String[] args) {
    Base a = new Last();
    a.act();
    a.t.右を向く();
    a.act();
    a.t.後に戻る();
  }
}
class Base {
  Turtle t;
  Base() {
    this.t = new Turtle(2, 2);
  }
  void act() {
    this.t.前に進む();
    this.t.右を向く();
  }
}
class Middle extends Base {
  void act() {
    super.act();
    this.t.前に進む();
  }
}
class Last extends Middle {
  void act() {
    super.act();
    this.t.左を向く();
  }
}`,
  },
  challengeII5StateOverride: {
    generation: generation.modifiers,
    title: '状態によって親の動作を選ぶ',
    program: `public class Main {
  public static void main(String[] args) {
    Base a = new Alternating();
    a.act();
    a.act();
    a.act();
    a.act();
  }
}
class Base {
  Turtle t;
  int count;
  Base() {
    this.t = new Turtle(2, 2);
    this.count = 0;
  }
  void act() {
    this.t.前に進む();
  }
}
class Alternating extends Base {
  void act() {
    this.count++;
    if (this.count % 2 == 1) {
      super.act();
    } else {
      this.t.右を向く();
      this.t.前に進む();
    }
  }
}`,
  },
} as const;
