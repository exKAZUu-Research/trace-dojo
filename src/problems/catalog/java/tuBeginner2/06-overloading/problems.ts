import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  package1: {
    title: 'パッケージ(1)',
    program: `// トレース道場では、複数ファイルの内容をまとめて表示する。

// -------------- Main.java ここから --------------
import turtle.FastTurtle;
public class Main {
  public static void main(String[] a) {
    FastTurtle fast = new FastTurtle();
    fast.drawLine();
  }
}
// -------------- Main.java ここまで --------------

// -------- turtle/MyTurtle.java ここから --------
package turtle;
public class MyTurtle {
  private Turtle t = new Turtle();
  public void drawLine() {
    for (int i = 0; i < this.length(); i++)
      this.t.前に進む();
  }
  protected int length() { return 2; }
}
// -------- turtle/MyTurtle.java ここまで --------

// ------- turtle/FastTurtle.java ここから -------
package turtle;
public class FastTurtle extends MyTurtle {
  @Override protected int length() { return 3; }
}
// ------- turtle/FastTurtle.java ここまで -------`,
  },
  package2: {
    title: 'パッケージ(2)',
    program: `// トレース道場では、複数ファイルの内容をまとめて表示する。

// -------------- Main.java ここから --------------
import turtle.BoldLineTurtle;
public class Main {
  public static void main(String[] a) {
    BoldLineTurtle t = new BoldLineTurtle();
    t.draw();
  }
}
// -------------- Main.java ここまで --------------

// -------- turtle/LineTurtle.java ここから --------
package turtle;
public class LineTurtle {
  protected Turtle t = new Turtle();
  public void draw() {
    for (int i = 0; i < 3; i++)
      this.forward();
  }
  protected void forward() {
  \tthis.t.前に進む();
  }
}
// -------- turtle/LineTurtle.java ここまで --------

// ------- turtle/BoldLineTurtle.java ここから -------
package turtle;
public class BoldLineTurtle extends LineTurtle {
  @Override protected void forward() {
		this.t.右を向く();
		this.t.前に進む();
		this.t.左を向く();
		this.t.前に進む();
		this.t.左を向く();
		this.t.前に進む();
		this.t.右を向く();
  }
}
// ------- turtle/BoldLineTurtle.java ここまで -------`,
  },
  package3: {
    title: 'パッケージ(3)',
    program: `// トレース道場では、複数ファイルの内容をまとめて表示する。

// -------------- Main.java ここから --------------
import turtle.*;
public class Main {
  public static void main(String[] a) {
    LineTurtle[] ts = {
      new LineTurtle(0, 0),
      new LongLineTurtle(3, 0)
    };
    for (LineTurtle t : ts)
      t.draw();
  }
}
// -------------- Main.java ここまで --------------

// -------- turtle/LineTurtle.java ここから --------
package turtle;
public class LineTurtle {
  protected Turtle t;
  public LineTurtle(int x, int y) {
    this.t = new Turtle(x, y);
  }
  public void draw() {
    for (int i = 0; i < 3; i++)
      this.forward();
  }
  protected void forward() {
  \tthis.t.前に進む();
  }
}
// -------- turtle/LineTurtle.java ここまで --------

// ------- turtle/LongLineTurtle.java ここから -------
package turtle;
public class LongLineTurtle extends LineTurtle {
  public LongLineTurtle(int x, int y) {
    super(x, y);
  }
  @Override protected void forward() {
		this.t.前に進む();
		this.t.前に進む();
  }
}
// ------- turtle/LongLineTurtle.java ここまで -------`,
  },
  overload1: {
    title: 'オーバーロード(1)',
    program: `public class Main {
  public static void main(String[] args) {
    CurveTurtle t = new CurveTurtle();
    t.drawCurve();
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  void drawLine(int steps) {
    for (int i = 0; i < steps; i++)
      this.t.前に進む();
  }
  void drawLine() {
    this.drawLine(2);
  }
}
class CurveTurtle extends MyTurtle {
  void drawCurve() {
    this.drawLine(3);
    this.t.右を向く();
    this.drawLine();
  }
}`,
  },
  overload2: {
    title: 'オーバーロード(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.operate(0);
    t.operate("right");
    t.operate("up");
    t.operate(1);
    t.operate(0);
  }
}
class MyTurtle {
  private Turtle t = new Turtle(0, 0);
  public void operate(int n) {
    if (n == 0) {
      this.t.前に進む();
    } else if (n == 1) {
      this.t.右を向く();
      this.t.前に進む();
      this.t.左を向く();
    }
  }
  public void operate(String s) {
    if (s.equals("up")) {
      operate(0);
    } else if (s.equals("right")) {
      operate(1);
    }
  }
}`,
  },
  overload3: {
    title: 'オーバーロード(3)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.drawLine(max(2, 3));
    t.t.右を向く();
    t.drawLine(max(2, 3, 4));
    t.t.右を向く();
    t.drawLine(max(2, 1));
    t.t.右を向く();
    t.drawLine(max(3, 2, 1));
    t.t.右を向く();
  }
  public static int max(int a, int b) {
    if (a > b) return a;
    else return b;
  }
  public static int max(int a, int b, int c) {
    if (a >= b && a >= c) return a;
    else if (b >= c) return b;
    else return c;
  }
}
class MyTurtle {
  public Turtle t = new Turtle();
  public void drawLine(int steps) {
    for (int i = 0; i < steps; i++)
      this.t.前に進む();
  }
}`,
  },
  overload4: {
    title: 'オーバーロード(4)',
    program: `public class Main {
  public static void main(String[] a) {
    MyTurtle t = new MyTurtle();
    t.move(2);
    t.move(1, 3);
    t.move(-3);
    t.move(-1, 0);
    t.move(4, 2);
    t.move(0, -4);
  }
}
public class MyTurtle {
  private Turtle t = new Turtle(0, 0);
  public void move(int dy) {
    while (dy > 0) {
      dy--;
      this.t.前に進む();
    }
    while (dy < 0) {
      dy++;
      this.t.後に戻る();
    }
  }
  public void move(int dx, int dy) {
    move(dy);
    if (dx != 0) {
      this.t.右を向く();
      while (dx > 0) {
        dx--;
        this.t.前に進む();
      }
      while (dx < 0) {
        dx++;
        this.t.後に戻る();
      }
      this.t.左を向く();
    }
  }
}`,
  },
  overloadAndOverride1: {
    title: 'オーバーロードとオーバーライド(1)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m2 = new MyTurtle2();
    m2.drawLine();
    MyTurtle m3 = new MyTurtle3();
    m3.drawLine();
    MyTurtle[] ms = { m2, m3 };
    for (MyTurtle m : ms) {
      m.t.右を向く();
      m.drawLine();
    }
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  void drawLine(int steps) {
    for (int i = 0; i < steps; i++)
      this.t.前に進む();
  }
  void drawLine() {
    this.drawLine(2);
  }
}
class MyTurtle2 extends MyTurtle {
  @Override void drawLine() {
    this.drawLine(4);
  }
}
class MyTurtle3 extends MyTurtle {
  @Override void drawLine() {
    this.drawLine(3);
  }
}`,
  },
  overloadAndOverride2: {
    title: 'オーバーロードとオーバーライド(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m2 = new MyTurtle2();
    m2.drawLine(2);
    MyTurtle m3 = new MyTurtle3();
    m3.drawLine(1);
    MyTurtle[] ms = { m2, m3 };
    for (MyTurtle m : ms) {
      m.t.右を向く();
      m.drawLine();
    }
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  void drawLine(int steps) {
    for (int i = 0; i < steps; i++)
      this.t.前に進む();
  }
  void drawLine() {
    this.drawLine(2);
  }
}
class MyTurtle2 extends MyTurtle {
  @Override void drawLine() {
    this.drawLine(3);
  }
}
class MyTurtle3 extends MyTurtle {
  @Override void drawLine() {
    this.drawLine(4);
  }
}`,
  },
  overloadAndOverride3: {
    title: 'オーバーロードとオーバーライド(3)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m1 = new MyTurtle();
    m1.drawLine(4);
    MyTurtle m2 = new MyTurtle2();
    m2.drawLine(3);
    MyTurtle m3 = new MyTurtle3();
    m3.drawLine(1);
    MyTurtle[] ms = { m1, m2, m3 };
    for (MyTurtle m : ms) {
      m.t.右を向く();
      m.drawLine();
    }
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  void drawLine(int steps) {
    for (int i = 0; i < steps; i++)
      this.t.前に進む();
  }
  void drawLine() {
    this.drawLine(2);
  }
}
class MyTurtle2 extends MyTurtle {
  @Override void drawLine() {
    this.drawLine(3);
  }
}
class MyTurtle3 extends MyTurtle2 {
  @Override void drawLine(int steps) {
    // MyTurtleクラスの "drawLine(int steps)" を呼ぶ。
    super.drawLine(steps * 2);
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner2L6PackageValue',
    'パッケージのクラス',
    (variant) => `
// Main.java
import coordinates.Coordinate;
public class Main {
  public static void main(String[] args) {
    int x = Coordinate.getValue();
    Turtle t = new Turtle(x, 0);
  }
}
// coordinates/Coordinate.java
package coordinates;
public class Coordinate {
  public static int getValue() {
    return ${variant};
  }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L6OverloadCall',
    '引数のある呼び出し',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Parent b = new Parent();
    int x = b.getValue(${variant});
    Turtle t = new Turtle(x, 0);
  }
}
class Parent {
  int getValue() {
    return 0;
  }
  int getValue(int value) {
    return value;
  }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L6OverloadDispatch',
    '型と呼び出し',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Parent b = new Child();
    int x = b.getValue(${variant});
    Turtle t = new Turtle(x, 0);
  }
}
class Parent {
  int getValue() {
    return 0;
  }
  int getValue(int value) {
    return value;
  }
}
class Child extends Parent {
  @Override int getValue(int value) {
    return value + 1;
  }
}
`
  ),

  challengeII6StoredDefault: {
    generation: generation.modifiers,
    title: '引数なしの呼び出しが保存値を使う',
    program: `public class Main {
  public static void main(String[] args) {
    Dial d = new Dial();
    d.act();
    d.amount = 0;
    d.act();
    d.act(1);
    d.amount = 2;
    d.act();
  }
}
class Dial {
  Turtle t;
  int amount;
  Dial() {
    this.t = new Turtle(2, 2);
    this.amount = 1;
  }
  void act() {
    this.act(this.amount);
  }
  void act(int value) {
    if (value > 0) {
      this.t.前に進む();
    }
    this.t.右を向く();
  }
}`,
  },
  challengeII6BooleanAndNumber: {
    generation: generation.modifiers,
    title: '論理値と整数で異なる設定',
    program: `public class Main {
  public static void main(String[] args) {
    Dial d = new Dial();
    d.set(1);
    d.set(true);
    d.move();
    d.set(false);
    d.move();
    d.set(0);
    d.move();
  }
}
class Dial {
  Turtle t;
  int count;
  boolean right;
  Dial() {
    this.t = new Turtle(2, 2);
    this.count = 0;
    this.right = false;
  }
  void set(int value) {
    this.count = value;
  }
  void set(boolean value) {
    this.right = value;
  }
  void move() {
    if (this.right) {
      this.t.右を向く();
    }
    if (this.count > 0) {
      this.t.前に進む();
    }
  }
}`,
  },
  challengeII6OneAndTwoFields: {
    generation: generation.modifiers,
    title: '引数の数によって更新するフィールドが違う',
    program: `public class Main {
  public static void main(String[] args) {
    Dial d = new Dial();
    d.change(2, 1);
    d.move();
    d.change(0);
    d.move();
    d.change(1, 2);
    d.move();
  }
}
class Dial {
  Turtle t;
  int left;
  int right;
  Dial() {
    this.t = new Turtle(2, 2);
    this.left = 0;
    this.right = 0;
  }
  void change(int value) {
    this.left = value;
  }
  void change(int first, int second) {
    this.left = first;
    this.right = second;
  }
  void move() {
    if (this.left > this.right) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}`,
  },
  challengeII6ObjectOrDefault: {
    generation: generation.modifiers,
    title: '引数の亀と保存された亀を使い分ける',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(2, 2);
    Turtle b = new Turtle(4, 2);
    Dial d = new Dial(a);
    d.draw();
    d.draw(b);
    a.後に戻る();
    d.draw();
    b.左を向く();
  }
}
class Dial {
  Turtle saved;
  Dial(Turtle initial) {
    this.saved = initial;
  }
  void draw() {
    this.draw(this.saved);
  }
  void draw(Turtle target) {
    target.右を向く();
    target.前に進む();
  }
}`,
  },
  challengeII6TextAndCount: {
    generation: generation.modifiers,
    title: '文字列と整数のオーバーロード',
    program: `public class Main {
  public static void main(String[] args) {
    Dial d = new Dial();
    d.command(1);
    d.move();
    d.command("turn");
    d.move();
    d.command(0);
    d.move();
    d.command("turn");
  }
}
class Dial {
  Turtle t;
  int count;
  Dial() {
    this.t = new Turtle(2, 2);
    this.count = 0;
  }
  void command(int value) {
    this.count = value;
  }
  void command(String text) {
    this.t.右を向く();
  }
  void move() {
    if (this.count == 1) {
      this.t.前に進む();
    }
    this.t.左を向く();
  }
}`,
  },
  challengeII6InheritedSignature: {
    generation: generation.modifiers,
    title: '親の引数ありと子の引数なし',
    program: `public class Main {
  public static void main(String[] args) {
    Child d = new Child();
    d.act(1);
    d.act();
    d.act(0);
    d.act();
    d.t.左を向く();
    d.t.前に進む();
  }
}
class Parent {
  Turtle t;
  Parent() {
    this.t = new Turtle(2, 1);
  }
  void act(int value) {
    if (value > 0) {
      this.t.前に進む();
    }
    this.t.右を向く();
  }
}
class Child extends Parent {
  void act() {
    this.t.左を向く();
    this.t.前に進む();
  }
}`,
  },
  challengeII6DelegatedOverride: {
    generation: generation.modifiers,
    title: '引数なしの親メソッドから子へ到達する',
    program: `public class Main {
  public static void main(String[] args) {
    Parent d = new Child();
    d.act();
    d.act(0);
    d.act();
  }
}
class Parent {
  Turtle t;
  Parent() {
    this.t = new Turtle(2, 2);
  }
  void act() {
    this.act(1);
    this.t.右を向く();
  }
  void act(int value) {
    this.t.前に進む();
  }
}
class Child extends Parent {
  void act(int value) {
    if (value > 0) {
      this.t.左を向く();
    }
    this.t.前に進む();
    this.t.右を向く();
  }
}`,
  },
  challengeII6ChosenSuperSignature: {
    generation: generation.modifiers,
    title: 'superで引数のある親の動作を選ぶ',
    program: `public class Main {
  public static void main(String[] args) {
    Child d = new Child();
    d.act();
    d.act(1);
    d.act();
  }
}
class Parent {
  Turtle t;
  Parent() {
    this.t = new Turtle(3, 2);
  }
  void act() {
    this.t.左を向く();
    this.t.前に進む();
  }
  void act(int value) {
    if (value == 1) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}
class Child extends Parent {
  void act() {
    super.act(1);
    this.t.左を向く();
    this.t.前に進む();
  }
}`,
  },
  challengeII6ArrayOrScalar: {
    generation: generation.modifiers,
    title: '配列と一つの数を受け取る',
    program: `public class Main {
  public static void main(String[] args) {
    Dial d = new Dial();
    int[] values = {1, 2};
    d.load(values);
    d.move();
    d.load(1);
    d.move();
    values[0] = 0;
    d.load(values);
    d.move();
  }
}
class Dial {
  Turtle t;
  int amount;
  Dial() {
    this.t = new Turtle(2, 2);
    this.amount = 0;
  }
  void load(int value) {
    this.amount = value;
  }
  void load(int[] values) {
    this.amount = values[0] + values[1];
  }
  void move() {
    if (this.amount > 1) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}`,
  },
  challengeII6ArgumentOrder: {
    generation: generation.modifiers,
    title: '同じ個数でも引数の型の順で選ぶ',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(2, 2);
    Turtle b = new Turtle(4, 2);
    Order.act(1, a);
    Order.act(b, 1);
    Order.act(0, b);
    Order.act(a, 0);
    a.前に進む();
    b.後に戻る();
  }
}
class Order {
  static void act(int value, Turtle target) {
    if (value == 1) {
      target.右を向く();
    }
    target.前に進む();
  }
  static void act(Turtle target, int value) {
    target.前に進む();
    if (value == 1) {
      target.左を向く();
    }
  }
}`,
  },
} as const;
