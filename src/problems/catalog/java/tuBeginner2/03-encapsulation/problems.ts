import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  encapsulation: {
    title: 'カプセル化',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle();
    t.moveForward();
    t.changeSpeed(1);
    t.moveForward();
  }
}

class MyTurtle {
  private Turtle t = new Turtle();
  private int speed = 2;

  public void moveForward() {
    for (int i = 0; i < this.speed; i++) {
      this.t.前に進む();
    }
  }
  public void changeSpeed(int speed) {
    this.speed = speed;
  }
}`,
  },
  withoutEncapsulation: {
    title: 'カプセル化なし(1)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle();
    drawSquare(t, 2);
    drawSquare(t, 3);
  }

  static void drawSquare(Turtle t, int size) {
    for (int i = 0; i < 4; i++) {
      for (int j = 0; j < size - 1; j++) {
        t.前に進む();
      }
      t.右を向く();
    }
  }
}`,
  },
  withEncapsulation: {
    title: 'カプセル化あり(1)',
    program: `public class Main {
  public static void main(String[] args) {
    SquareTurtle t = new SquareTurtle();
    t.draw(2);
    t.draw(3);
  }
}

class SquareTurtle {
  private Turtle t = new Turtle(0, 0);

  void draw(int size) {
    for (int i = 0; i < 4; i++) {
      for (int j = 0; j < size - 1; j++) {
        this.t.前に進む();
      }
      this.t.右を向く();
    }
  }
}`,
  },
  withoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle();
    drawCurve(t, 3);
  }
  static void drawCurve(Turtle t, int speed) {
    drawLine(t, speed);
    t.右を向く();
    drawLine(t, speed);
  }
  static void drawLine(Turtle t, int speed) {
    for (int i = 0; i < speed; i++) {
      t.前に進む();
    }
  }
}`,
  },
  withEncapsulation2: {
    title: 'カプセル化あり(2)',
    program: `public class Main {
  public static void main(String[] args) {
    CurveTurtle t = new CurveTurtle();
    t.draw(2);
  }
}
class CurveTurtle {
  private Turtle t = new Turtle(0, 0);
  void draw(int speed) {
    this.drawLine(speed);
    this.t.右を向く();
    this.drawLine(speed);
  }
  void drawLine(int speed) {
    for (int i = 0; i < speed; i++) {
      this.t.前に進む();
    }
  }
}`,
  },
  withEncapsulation3: {
    title: 'カプセル化あり(3)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle(0, 0, 1);
    t.moveForward();
    t.moveForward();
    // 以下ではガベージコレクションで亀が消えることとする。
    t = new MyTurtle(2, 2, t.getSpeed() * 2);
    t.moveForward();
  }
}

class MyTurtle {
  private Turtle t;
  private int speed;

  MyTurtle(int x, int y, int speed) {
    this.t = new Turtle(x, y);
    this.speed = speed;
  }
  public int getSpeed() {
    return this.speed;
  }
  public void moveForward() {
    for (int i = 0; i < this.speed; i++) {
      this.t.前に進む();
    }
  }
}`,
  },
  withEncapsulation4: {
    title: 'カプセル化あり(4)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle(0, 0, 2);
    t.moveForward();
    t.setSpeed(t.getSpeed() * 3 / 2);
    t.moveForward();
    t.setSpeed(-1);
    t.moveForward();
    t.setSpeed(99);
    t.moveBackward();
  }
}

class MyTurtle {
  private Turtle t;
  private int speed;

  MyTurtle(int x, int y, int speed) {
    this.t = new Turtle(x, y);
    this.setSpeed(speed);
  }
  public int getSpeed() {
    return this.speed;
  }
  public void setSpeed(int speed) {
    if (speed < 0)      this.speed = 0;
    else if (5 < speed) this.speed = 5;
    else                this.speed = speed;
  }
  public void moveForward() {
    for (int i = 0; i < this.speed; i++)
      this.t.前に進む();
  }
  public void moveBackward() {
    for (int i = 0; i < this.speed; i++)
      this.t.後に戻る();
  }
}`,
  },
  withEncapsulation5: {
    title: 'カプセル化あり(5)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle(3, 0, 3);
    t.moveForward();
    t.changeSpeed(-2);
    t.moveForward();
    t.changeSpeed(5);
    t.moveForward();
  }
}

class MyTurtle {
  private Turtle t;
  private int speed;

  MyTurtle(int x, int y, int speed) {
    this.t = new Turtle(x, y);
    this.speed = speed;
  }
  public void moveForward() {
    // Math.abs(this.speed)は、this.speedの絶対値を返す。
    for (int i = 0; i < Math.abs(this.speed); i++) {
      this.t.前に進む();
    }
  }
  public void changeSpeed(int speed) {
    if (this.speed * speed < 0) {
      this.t.右を向く();
      this.t.右を向く();
    }
    this.speed = speed;
  }
}`,
  },
  withEncapsulation6: {
    title: 'カプセル化あり(6)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle(3, 3);
    t.moveForward();
    t.moveForward();
    t.teleport(0, 0);
    t.moveForward();
    t.teleport(6, 6);
  }
}

class MyTurtle {
  private Turtle t;

  MyTurtle(int x, int y) {
    this.t = new Turtle(x, y);
  }
  public void moveForward() {
    this.t.前に進む();
  }
  public void teleport(int x, int y) {
    // ガベージコレクションで元々の亀が消えることとする。
    this.t = new Turtle(x, y);
  }
}`,
  },
  withEncapsulation7: {
    title: 'カプセル化あり(7)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t = new MyTurtle(0, 0);
    t.setOperation("FFRFR");
    t.operate();
    t.setOperation("ABC");
    t.operate();
  }
}
class MyTurtle {
  private Turtle t;
  private String operation;

  MyTurtle(int x, int y) {
    this.t = new Turtle(x, y);
    this.operation = "F";
  }
  public void setOperation(String op) {
    this.operation = op;
  }
  public void operate() {
    for (int i = 0; i < this.operation.length(); i++) {
      switch (this.operation.charAt(i)) {
        case 'F':
          this.t.前に進む(); break;
        case 'B':
          this.t.後に戻る(); break;
        case 'R':
          this.t.右を向く(); break;
        case 'L':
          this.t.左を向く(); break;
      }
    }
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner2L3PublicField',
    '公開フィールド',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Box b = new Box();
    b.value = ${variant};
    Turtle t = new Turtle(b.value, 0);
  }
}
class Box {
  public int value = 0;
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L3Accessor',
    '値の設定と取得',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Box b = new Box();
    b.setValue(${variant});
    int x = b.getValue();
    Turtle t = new Turtle(x, 0);
  }
}
class Box {
  private int value = 3;
  public void setValue(int value) {
    this.value = value;
  }
  public int getValue() {
    return this.value;
  }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L3GuardedSetter',
    '条件のある設定',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Box b = new Box();
    b.setValue(${[-1, 1, 2][variant - 1]});
    int x = b.getValue();
    Turtle t = new Turtle(x, 0);
  }
}
class Box {
  private int value = 3;
  public void setValue(int value) {
    if (value >= 0) {
      this.value = value;
    }
  }
  public int getValue() {
    return this.value;
  }
}
`
  ),

  challengeII3RejectRequest: {
    generation: generation.modifiers,
    title: '範囲外の設定を受け付けない',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    v.setAmount(2);
    v.use();
    v.setAmount(4);
    v.use();
    v.setAmount(0);
    v.use();
    v.use();
  }
}
class Vault {
  private Turtle t;
  private int amount;
  Vault() {
    this.t = new Turtle(2, 2);
    this.amount = 1;
  }

  void setAmount(int value) {
    if (value >= 0 && value <= 2) {
      this.amount = value;
    }
  }
  void use() {
    if (this.amount == 2) {
      this.t.前に進む();
    }
    this.t.右を向く();
  }

}`,
  },
  challengeII3SpendRequest: {
    generation: generation.modifiers,
    title: 'まとめて使える残り回数',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    v.spend(2);
    v.spend(2);
    v.spend(1);
    v.spend(1);
  }
}
class Vault {
  private Turtle t;
  private int left;
  Vault() {
    this.t = new Turtle(2, 2);
    this.left = 3;
  }

  void spend(int requested) {
    if (requested <= this.left) {
      this.left -= requested;
      this.t.前に進む();
    }
    this.t.右を向く();
  }

}`,
  },
  challengeII3ToggleMode: {
    generation: generation.modifiers,
    title: '公開メソッドで方向モードを切り替える',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    v.move();
    v.toggle();
    v.move();
    v.move();
    v.toggle();
    v.move();
  }
}
class Vault {
  private Turtle t;
  private boolean right;
  Vault() {
    this.t = new Turtle(2, 2);
    this.right = true;
  }

  void toggle() {
    this.right = !this.right;
  }
  void move() {
    if (this.right) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII3ResetCounter: {
    generation: generation.modifiers,
    title: '位置を戻さずカウンタだけ戻す',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    v.pulse();
    v.pulse();
    v.reset();
    v.pulse();
  }
}
class Vault {
  private Turtle t;
  private int count;
  Vault() {
    this.t = new Turtle(2, 2);
    this.count = 0;
  }

  void reset() {
    this.count = 0;
  }
  void pulse() {
    this.count++;
    if (this.count == 1) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII3SavedGetter: {
    generation: generation.modifiers,
    title: '取得した数と現在の数',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    int saved = v.getCount();
    v.increase();
    v.choose(saved);
    int current = v.getCount();
    v.choose(current);
    v.increase();
    v.choose(saved);
  }
}
class Vault {
  private Turtle t;
  private int count;
  Vault() {
    this.t = new Turtle(2, 2);
    this.count = 1;
  }

  int getCount() {
    return this.count;
  }
  void increase() {
    this.count++;
    this.t.前に進む();
  }
  void choose(int saved) {
    if (saved < this.count) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII3TransferCredit: {
    generation: generation.modifiers,
    title: '取り出した値を別の操作へ渡す',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    int taken = v.withdraw();
    v.mark();
    v.deposit(taken);
    v.mark();
    v.mark();
  }
}
class Vault {
  private Turtle t;
  private int credit;
  Vault() {
    this.t = new Turtle(2, 2);
    this.credit = 2;
  }

  int withdraw() {
    int old = this.credit;
    this.credit = 0;
    return old;
  }
  void deposit(int value) {
    this.credit += value;
  }
  void mark() {
    if (this.credit > 1) {
      this.t.前に進む();
    }
    this.t.右を向く();
  }

}`,
  },
  challengeII3PairedUpdate: {
    generation: generation.modifiers,
    title: '二つの状態を一緒に更新',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    v.resize(2, 1);
    v.mark();
    v.resize(1, 2);
    v.mark();
    v.mark();
  }
}
class Vault {
  private Turtle t;
  private int width;
  private int height;
  Vault() {
    this.t = new Turtle(2, 2);
    this.width = 1;
    this.height = 1;
  }

  void resize(int x, int y) {
    this.width = x;
    this.height = y;
  }
  void mark() {
    if (this.width > this.height) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII3ThresholdPulse: {
    generation: generation.modifiers,
    title: '二回の要求で一度だけ進む',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    v.request();
    v.request();
    v.request();
    v.request();
  }
}
class Vault {
  private Turtle t;
  private int pending;
  Vault() {
    this.t = new Turtle(2, 2);
    this.pending = 0;
  }

  void request() {
    this.pending++;
    if (this.pending == 2) {
      this.t.前に進む();
      this.t.右を向く();
      this.pending = 0;
    }
  }

}`,
  },
  challengeII3BoundedChanges: {
    generation: generation.modifiers,
    title: '上限と下限のある増減',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    v.raise();
    v.raise();
    v.mark();
    v.lower();
    v.mark();
    v.raise();
    v.mark();
  }
}
class Vault {
  private Turtle t;
  private int level;
  Vault() {
    this.t = new Turtle(2, 2);
    this.level = 1;
  }

  void raise() {
    if (this.level < 2) {
      this.level++;
    }
  }
  void lower() {
    if (this.level > 0) {
      this.level--;
    }
  }
  void mark() {
    if (this.level == 2) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }

}`,
  },
  challengeII3ConsumeOldValue: {
    generation: generation.modifiers,
    title: '古い値を返してから更新する',
    program: `public class Main {
  public static void main(String[] args) {
    Vault v = new Vault();
    int first = v.take();
    v.mark(first);
    int second = v.take();
    v.mark(second);
    v.mark(second + 1);
  }
}
class Vault {
  private Turtle t;
  private int next;
  Vault() {
    this.t = new Turtle(2, 2);
    this.next = 1;
  }

  int take() {
    int old = this.next;
    this.next++;
    return old;
  }
  void mark(int value) {
    if (value == this.next) {
      this.t.左を向く();
    } else {
      this.t.右を向く();
    }
    this.t.前に進む();
  }

}`,
  },
} as const;
