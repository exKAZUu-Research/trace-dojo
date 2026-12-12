import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  exception1: {
    title: '例外(1)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    try {
      m.drawLine();
      m.drawLine();
    } catch (Exception e) {
      m.t.右を向く();
      m.t.前に進む();
    }
  }
}

class MyTurtle {
  public Turtle t = new Turtle();

  public void drawLine() {
    for (int i = 0; i < 4; i++) {
      if (!t.前に進めるか()) {
        throw new RuntimeException("前に進めない！");
      }
      this.t.前に進む();
    }
  }
}`,
  },
  exception2: {
    title: '例外(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    try {
      m.drawLine();
      m.drawLine();
    } catch (ArithmeticException e) {
      m.t.右を向く();
      m.t.前に進む();
    }
  }
}

class MyTurtle {
  public Turtle t = new Turtle();

  public void drawLine() {
    for (int i = 0; i < 4; i++) {
      if (!t.前に進めるか()) {
        throw new RuntimeException("前に進めない！");
      }
      this.t.前に進む();
    }
  }
}`,
  },
  exception3: {
    title: '例外(3)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    try {
      m.drawLine();
      m.drawLine();
    } catch (Exception e) {
      m.t.右を向く();
      m.t.前に進む();
      m.t.左を向く();
    }
  }
}

class MyTurtle {
  public Turtle t = new Turtle();

  public void drawLine() {
    for (int i = 0; i < 4; i++) {
      if (!t.前に進めるか()) {
        throw new RuntimeException("前に進めない！");
      }
      this.t.前に進む();
    }
  }
}`,
  },
  exception4: {
    title: '例外(4)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    try {
      m.drawLine();
      m.drawLine();
    } catch (Exception e) {
      m.t.前に進む();
      m.t.右を向く();
    }
  }
}

class MyTurtle {
  public Turtle t = new Turtle();

  public void drawLine() {
    try {
      for (int i = 0; i < 4; i++) {
        if (!t.前に進めるか()) {
          throw new RuntimeException("前に進めない！");
        }
        this.t.前に進む();
      }
    } catch (RuntimeException e) {
      t.右を向く();
      throw e; // catchした例外をもう一度throwする。
    }
  }
}`,
  },
  exception5: {
    title: '例外(5)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    try {
      m.drawLine();
      m.drawLine();
    } catch (RuntimeException e) {
      m.t.前に進む();
      throw e; // catchした例外をもう一度throwする。
    }
  }
}

class MyTurtle {
  public Turtle t = new Turtle();

  public void drawLine() {
    try {
      for (int i = 0; i < 4; i++) {
        if (!t.前に進めるか()) {
          throw new RuntimeException("前に進めない！");
        }
        this.t.前に進む();
      }
    } catch (RuntimeException e) {
      t.右を向く();
      throw e; // catchした例外をもう一度throwする。
    }
  }
}`,
  },
  originalException1: {
    title: '独自に定義した例外(1)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    m.drawLine();
    m.drawLine();
  }
}

class OutOfBoardException extends Exception { }

class MyTurtle {
  public Turtle t = new Turtle();

  public void drawLine() {
    try {
      for (int i = 0; i < 4; i++) {
        if (!this.t.前に進めるか()) {
          throw new OutOfBoardException();
        }
        this.t.前に進む();
      }
    } catch (Exception e) {
      this.t.右を向く();
      this.t.前に進む();
    }
  }
}`,
  },
  originalException2: {
    title: '独自に定義した例外(2)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    try {
      m.drawLine();
      m.drawLine();
    } catch (OutOfBoardException e) {
      m.t.右を向く();
      m.t.前に進む();
    }
  }
}

class MyTurtle {
  public Turtle t = new Turtle();

  public void drawLine() throws OutOfBoardException {
    for (int i = 0; i < 4; i++) {
      if (!this.t.前に進めるか()) {
        throw new OutOfBoardException();
      }
      this.t.前に進む();
    }
  }
}

class OutOfBoardException extends Exception { }`,
  },
  originalException3: {
    title: '独自に定義した例外(3)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    try {
      m.drawSquare();
    } catch (OutOfBoardException e) {
      m.t.右を向く();
      m.t.前に進む();
    } catch (ColoredException e) {
      m.t.前に進む();
      m.t.左を向く();
    }
  }
}

class OutOfBoardException extends Exception { }
class ColoredException extends Exception { }

class MyTurtle {
  public Turtle t = new Turtle();

  public void drawSquare()
        throws OutOfBoardException, ColoredException {
    for (int i = 0; i < 4; i++) {
      if (!this.t.前に進めるか()) {
        throw new OutOfBoardException();
      }
      if (this.t.前のマスが塗られているか()) {
        throw new ColoredException();
      }
      this.t.前に進む();
      this.t.右を向く();
    }
  }
}`,
  },
  originalException4: {
    title: '独自に定義した例外(4)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    try {
      m.drawSquare();
    } catch (Exception e) {
      m.t.左を向く();
      m.t.左を向く();
      m.t.前に進む();
    }
  }
}

class OutOfBoardException extends Exception { }
class ColoredException extends Exception { }

class MyTurtle {
  public Turtle t = new Turtle(5, 4);

  public void drawSquare()
        throws OutOfBoardException, ColoredException {
    for (int i = 0; i < 4; i++) {
      for (int j = 0; j < 2; j++) {
        if (!this.t.前に進めるか()) {
          throw new OutOfBoardException();
        }
        if (this.t.前のマスが塗られているか()) {
          throw new ColoredException();
        }
        this.t.前に進む();
      }
      this.t.右を向く();
    }
  }
}`,
  },
  originalException5: {
    title: '独自に定義した例外(5)',
    program: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle();
    for (int n = 0; n < 3; n++) {
      try {
        m.drawSquare(n + 1);
      } catch (OutOfBoardException e) {
        m.t.右を向く();
        m.t.右を向く();
      } catch (ColoredException e) {
        m.t.前に進む();
        m.t.前に進む();
      }
    }
  }
}

class OutOfBoardException extends Exception { }
class ColoredException extends Exception { }

class MyTurtle {
  public Turtle t = new Turtle(5, 5);

  public void drawSquare(int size)
        throws OutOfBoardException, ColoredException {
    for (int i = 0; i < 4; i++) {
      for (int j = 0; j < size; j++) {
        if (!this.t.前に進めるか()) {
          throw new OutOfBoardException();
        }
        if (this.t.前のマスが塗られているか()) {
          throw new ColoredException();
        }
        this.t.前に進む();
      }
      this.t.右を向く();
    }
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner2L7TrySuccess',
    'try の中の処理',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle(${variant}, 1);
    try {
      t.前に進む();
    } catch (RuntimeException e) {
      t.右を向く();
    }
  }
}

`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L7ExceptionSkip',
    '例外と後続の処理',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle(${variant}, 1);
    try {
      Stop.fail();
      t.前に進む();
    } catch (IllegalArgumentException e) {
      t.右を向く();
    }
  }
}
class Stop {
  static void fail() {
    throw new IllegalArgumentException();
  }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L7CustomException',
    '独自の例外',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle(${variant}, 1);
    try {
      throw new Stop();
    } catch (Stop e) {
      t.後に戻る();
    }
  }
}
class Stop extends Exception { }
`
  ),

  challengeII7ValidateBeforeMove: {
    generation: generation.exceptions,
    title: '進む前の例外',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        try {
            advance(t, -1);
            t.左を向く();
        } catch (RuntimeException e) {
            t.右を向く();
            t.前に進む();
        }
        advance(t, 2);
        t.左を向く();
        t.前に進む();
    }
    static void advance(Turtle t, int count) {
        if (count < 0) {
            throw new RuntimeException();
        }
        for (int i = 0; i < count; i++) {
            t.前に進む();
        }
    }
}`,
  },
  challengeII7PartialProgress: {
    generation: generation.exceptions,
    title: '途中まで進んだ後の例外',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        try {
            risky(t, 0);
            t.後に戻る();
        } catch (RuntimeException e) {
            t.右を向く();
            t.前に進む();
        }
        t.左を向く();
        t.前に進む();
        t.後に戻る();
        t.右を向く();
    }
    static void risky(Turtle t, int count) {
        t.前に進む();
        if (count == 0) {
            throw new RuntimeException();
        }
        t.左を向く();
    }
}`,
  },
  challengeII7SkippedTrySuffix: {
    generation: generation.exceptions,
    title: '実行されないtryの続き',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int remaining = 1;
        try {
            t.前に進む();
            remaining--;
            reject(remaining);
            t.左を向く();
            t.前に進む();
        } catch (RuntimeException e) {
            t.右を向く();
            t.前に進む();
        }
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
    static void reject(int value) {
        if (value == 0) {
            throw new RuntimeException();
        }
    }
}`,
  },
  challengeII7LocalRecovery: {
    generation: generation.exceptions,
    title: 'メソッド内で回復する',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        visit(t, 0);
        t.前に進む();
        visit(t, 1);
        t.右を向く();
        t.前に進む();
    }
    static void visit(Turtle t, int value) {
        try {
            t.前に進む();
            if (value == 0) {
                throw new RuntimeException();
            }
            t.右を向く();
        } catch (RuntimeException e) {
            t.左を向く();
            t.後に戻る();
        }
    }
}`,
  },
  challengeII7RethrowHeading: {
    generation: generation.exceptions,
    title: '向きを変えて投げ直す',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        try {
            inner(t, 1);
            t.左を向く();
        } catch (RuntimeException e) {
            t.前に進む();
            t.前に進む();
        }
        t.左を向く();
        t.前に進む();
        t.後に戻る();
        t.右を向く();
    }
    static void inner(Turtle t, int n) {
        try {
            t.前に進む();
            if (n == 1) {
                throw new RuntimeException();
            }
        } catch (RuntimeException e) {
            t.右を向く();
            throw e;
        }
    }
}`,
  },
  challengeII7SecondRequestRejected: {
    generation: generation.exceptions,
    title: '二度目の依頼で例外',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        try {
            request(t, 1);
            request(t, 0);
            t.後に戻る();
        } catch (EmptyRequest e) {
            t.右を向く();
            t.前に進む();
        }
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
    static void request(Turtle t, int amount) {
        if (amount == 0) {
            throw new EmptyRequest();
        }
        t.前に進む();
        t.前に進む();
    }
}
class EmptyRequest extends RuntimeException {}`,
  },
  challengeII7BudgetException: {
    generation: generation.exceptions,
    title: '残りがなくなった例外',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int remaining = 1;
        try {
            for (int i = 0; i < 3; i++) {
                check(remaining);
                t.前に進む();
                remaining--;
            }
        } catch (NoBudget e) {
            t.右を向く();
            t.前に進む();
        }
        t.左を向く();
        t.前に進む();
    }
    static void check(int remaining) {
        if (remaining <= 0) {
            throw new NoBudget();
        }
    }
}
class NoBudget extends RuntimeException {}`,
  },
  challengeII7CatchEachIteration: {
    generation: generation.exceptions,
    title: '各回の例外を受け止める',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 3; i++) {
            try {
                check(i);
                t.前に進む();
            } catch (SkippedVisit e) {
                t.右を向く();
            }
        }
        t.前に進む();
        t.左を向く();
    }
    static void check(int n) {
        if (n == 1) {
            throw new SkippedVisit();
        }
    }
}
class SkippedVisit extends RuntimeException {}`,
  },
  challengeII7CatchWholeLoop: {
    generation: generation.exceptions,
    title: 'ループ全体から抜ける例外',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        try {
            for (int i = 0; i < 4; i++) {
                t.前に進む();
                check(i);
            }
        } catch (RouteFinished e) {
            t.右を向く();
            t.前に進む();
        }
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
    static void check(int n) {
        if (n == 1) {
            throw new RouteFinished();
        }
    }
}
class RouteFinished extends RuntimeException {}`,
  },
  challengeII7TranslatedException: {
    generation: generation.exceptions,
    title: '例外を別の種類に変える',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        try {
            convert(t, 0);
            t.後に戻る();
        } catch (RouteAlert e) {
            t.前に進む();
            t.左を向く();
            t.前に進む();
        }
        t.後に戻る();
        t.右を向く();
        t.前に進む();
    }
    static void convert(Turtle t, int n) {
        try {
            t.前に進む();
            if (n == 0) {
                throw new RuntimeException();
            }
        } catch (RuntimeException e) {
            t.右を向く();
            throw new RouteAlert();
        }
    }
}
class RouteAlert extends RuntimeException {}`,
  },
} as const;
