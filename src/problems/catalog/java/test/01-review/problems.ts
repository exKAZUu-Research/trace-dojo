import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  test1: {
    generation: generation.exceptions,
    title: 'ステップ実行のテスト用問題(1)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle c = new Turtle();
    c.forward();
    c.forward();
    c.forward();
  }
}`,
  },
  test2: {
    generation: generation.exceptions,
    title: 'ステップ実行のテスト用問題(2)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle c = new Turtle();
    for (int i = 0; i < 2; i++) {
      c.forward();
      c.forward();
      c.turnRight();
    }
  }
}`,
  },
  test3: {
    generation: generation.exceptions,
    title: 'ステップ実行のテスト用問題(3)',
    program: `public class Main {
  public static void main(String[] args) {
    int a = 1;
    if (a > 0) {
      int b = 2;
      a = f(a, b);
    }
    int c = a * 2;
  }

  public static int f(int x, int y) {
    int a = x * y;
    return a;
  }
}`,
  },
  test4: {
    generation: generation.exceptions,
    title: 'ステップ実行のテスト用問題(4)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle c1 = new Turtle();
    c1.forward();
    c1.turnRight();
    int i = 0;
    c1.forward();

    Turtle c2 = new Turtle(2, 3, "G");
    c2.forward();
    String foo = "あいうえお";
    int bar = <1-100>;
    i = bar + 1;
    c2.forward();
    c2.forward();
  }
}`,
  },
  test5: {
    generation: generation.exceptions,
    title: 'チェックポイント取得のテスト用問題',
    program: `public class Straight {
  public static void main(String[] args) {
    var c = new Turtle();
    c.前に進む();
    c.前に進む();
    c.右を向く();
    c.前に進む();
    c.前に進む();
    c.前に進む();
    c.前に進む();
  }
}`,
  },
  test9: {
    generation: generation.exceptions,
    title: 'ステップ実行のテスト用問題(9)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle t1 = new MyTurtle();
    Settings.speed = 2;
    t1.moveForward();

    MyTurtle2 t2 = new MyTurtle2(2, 2);
    Settings.increaseSpeed();
    t1.moveForward();
    t2.moveForward();
  }
}

class Settings {
  static public int speed;

  public static void increaseSpeed() {
    speed++;
  }
}

class MyTurtle {
  private Turtle t = new Turtle();

  void moveForward() {
    for (int i = 0; i < Settings.speed; i++) {
      this.t.前に進む();
    }
  }
}

class MyTurtle2 {
  private Turtle t;

  MyTurtle2(int x, int y) {
    this.t = new Turtle(x, y);
  }
  void moveForward() {
    for (int i = 0; i < Settings.speed; i++) {
      this.t.前に進む();
    }
  }
}`,
  },
  oop1: {
    generation: generation.exceptions,
    title: 'オブジェクト指向プログラミング(1)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(1, 1);
    Turtle t2 = new Turtle(3, 3);
    t1.前に進む();
    t2.前に進む();
    t1.前に進む();
    t2.前に進む();
  }
}`,
  },
  oop2: {
    generation: generation.exceptions,
    title: 'オブジェクト指向プログラミング(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle(0, 0, 2);
    m.forward();
  }
}

class MyTurtle {
  private int speed;
  private Turtle c;
  public MyTurtle(int x, int y, int speed) {
    this.speed = speed;
    this.c = new Turtle(x, y);
  }
  public void forward() {
    for (int i = 0; i < this.speed; i++) {
      this.c.前に進む();
    }
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1TestL1HeadingOnly',
    '向きだけを変える',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(${variant}, 2);
        t.左を向く();
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1TestL1ScalarUpdate',
    '値を一度更新する',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(${variant}, 2);
        int value = ${variant};
        value--;
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1TestL1SingleAlias',
    '同じ亀を別の名前で動かす',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(${variant}, 2);
        Turtle cursor = t;
        cursor.後に戻る();
    }
}
`
  ),
} as const;
