import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  multiObject1: {
    title: '複数のオブジェクトを使おう(1)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(1, 1);
    Turtle t2 = new Turtle(3, 3);
    t1.前に進む();
    t1.右を向く();
    t2.前に進む();
    t2.左を向く();
  }
}`,
  },
  multiObject2: {
    title: '複数のオブジェクトを使おう(2)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(1, 1);
    t1.前に進む();
    t1.右を向く();
    Turtle t2 = new Turtle(3, 3);
    t2.前に進む();
    t2.左を向く();
    t2.前に進む();
  }
}`,
  },
  multiObject3: {
    title: '複数のオブジェクトを使おう(3)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(1, 4);
    Turtle t2 = new Turtle(5, 4);
    Turtle t3 = new Turtle(2, 1);

    t1.右を向く();
    t1.右を向く();
    t1.前に進む();

    t2.左を向く();
    t2.左を向く();
    t2.前に進む();

    t3.右を向く();
    t3.前に進む();
    t3.前に進む();
  }
}`,
  },
  multiObject4: {
    title: '複数のオブジェクトを使おう(4)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(0, 6);
    Turtle t2 = new Turtle(6, 0);

    t1.右を向く();
    t1.右を向く();

    for (int i = 0; i < 5; i++) {
      t1.前に進む();
      t2.前に進む();
      if (i % 2 == 0) {
        t1.左を向く();
        t2.左を向く();
      } else {
        t1.右を向く();
        t2.右を向く();
      }
    }
  }
}`,
  },
  multiObject5: {
    title: '複数のオブジェクトを使おう(5)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(0, 3);
    Turtle t2 = new Turtle(4, 3);
    Turtle t3 = new Turtle(0, 0);
    Turtle t4 = new Turtle(1, 6);
    Turtle t5 = new Turtle(6, 4);

    t1.右を向く();

    while (t1.前に進めるか()) {
      while (t1.前に進めるか()) {
        t1.前に進む();
      }
      t1.右を向く();
    }
  }
}`,
  },
  multiObject6: {
    title: '複数のオブジェクトを使おう(6)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle[] turtles = new Turtle[3];
    for (int i = 0; i < turtles.length; i++) {
      turtles[i] = new Turtle(1 + i * 2, 0);
    }

    for (int i = 0; i < 3; i++) {
      for (int j = 0; j < turtles.length; j++) {
        N歩前に進める(turtles[j], j);
      }
    }
  }

  static void N歩前に進める(Turtle t, int n) { // atomic
    for (int i = 0; i < n; i++) {
      t.前に進む();
    }
  }
}`,
  },
  garbageCollection1: {
    title: 'ガベージコレクション(1)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle t1 = new Turtle(1, 1);
    t1.前に進む();
    t1.右を向く();
    Turtle t2 = new Turtle(3, 3);
    t2.前に進む();
    // ガベージコレクションで亀が消えることとする。
    t2 = t1;
    t2.前に進む();
  }
}`,
  },
  garbageCollection2: {
    title: 'ガベージコレクション(2)',
    program: `public class Main {
  public static void main(String[] args) {
  Turtle t1 = new Turtle(1, 1);
  Turtle t2 = new Turtle(3, 3);
  Turtle t3 = new Turtle(5, 5);

  t1.前に進む();
  t2.前に進む();
  t3.前に進む();

  // ガベージコレクションで亀が消えることとする。
  t2 = t1;
  // ガベージコレクションで亀が消えることとする。
  t3 = t2;

  t3.前に進む();
  t2.前に進む();
  t1.前に進む();
  }
}`,
  },
  garbageCollection3: {
    title: 'ガベージコレクション(3)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle[] turtles = new Turtle[2];
    turtles[0] = new Turtle(2, 3);
    turtles[1] = new Turtle(3, 4);

    for (int i = 0; i < turtles.length; i++)
      N回右を向く(turtles[i], i);
    for (int i = 0; i < turtles.length; i++)
      N回前に進む(turtles[i], 3);

    // ガベージコレクションで亀が消えることとする。
    turtles[0] = new Turtle(4, 3);
    // ガベージコレクションで亀が消えることとする。
    turtles[1] = new Turtle(3, 2);

    for (int i = 0; i < turtles.length; i++)
      N回左を向く(turtles[i], i);
    for (int i = 0; i < turtles.length; i++)
      N回前に進む(turtles[i], 3);
  }

  static void N回前に進む(Turtle t, int n) { // atomic
    for (int i = 0; i < n; i++) t.前に進む();
  }
  static void N回右を向く(Turtle t, int n) { // atomic
    for (int i = 0; i < n; i++) t.右を向く();
  }
  static void N回左を向く(Turtle t, int n) { // atomic
    for (int i = 0; i < n; i++) t.左を向く();
  }
}`,
  },
  garbageCollection4: {
    title: 'ガベージコレクション(4)',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle[] turtles = new Turtle[5];
    for (int i = 0; i < turtles.length; i++) {
      turtles[i] = new Turtle(i, 0);
    }

    for (int i = 0; i < turtles.length; i++) {
      // nullは、何も参照していないことを示す特別な値。
      // ガベージコレクションで亀が消えることとする。
      turtles[i] = null;

      for (Turtle t : turtles) {
        if (t != null) {
          t.前に進む();
        }
      }
    }
  }
}`,
  },
  garbageCollection5: {
    title: 'ガベージコレクション(5)',
    program: `public class Main {
  public static void main(String[] args) {
    線を描く(1, 1, 1, 5);
    線を描く(1, 5, 2, 5);
    Turtle t = new Turtle(3, 3);
  }

  static void 線を描く(int x, int y, int dir, int len) {
    Turtle t = new Turtle(x, y);
    for (int i = 0; i < dir; i++) {
      t.右を向く();
    }
    for (int i = 0; i < len - 1; i++) {
      t.前に進む();
    }
    // 線を描く()メソッドが終わると変数tはなくなり、亀も消えることとする。
  }
}`,
  },
  garbageCollection6: {
    title: 'ガベージコレクション(6)',
    program: `public class Main {
  public static void main(String[] args) {
    正方形を描く(0, 0, 6);
    正方形を描く(3, 3, 3);
    Turtle t = new Turtle(3, 3);
  }

  static void 正方形を描く(int x, int y, int size) {
    線を描く(x, y, 0, size);
    線を描く(x, y + size, 1, size);
    線を描く(x + size, y + size, 2, size);
    線を描く(x + size, y, 3, size);
  }

  static void 線を描く(int x, int y, int dir, int len) {
    Turtle t = new Turtle(x, y);
    for (int i = 0; i < dir; i++) {
      t.右を向く();
    }
    for (int i = 0; i < len - 1; i++) {
      t.前に進む();
    }
    // 線を描く()メソッドが終わると変数tはなくなり、亀も消えることとする。
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner2L1IndependentTurns',
    'それぞれの向き',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(${variant}, 1);
    Turtle b = new Turtle(${variant}, 3);
    a.右を向く();
    b.左を向く();
  }
}

`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L1AliasTurn',
    '同じオブジェクト',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle(${variant}, 1);
    Turtle alias = t;
    alias.右を向く();
    t.前に進む();
  }
}

`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L1ReferenceTarget',
    '参照先の変更',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(${variant}, 1);
    Turtle b = new Turtle(${variant}, 3);
    Turtle active = a;
    active = b;
    active.後に戻る();
  }
}

`
  ),

  challengeII1SharedHeading: {
    generation: generation.arrays,
    title: '同じ亀を指す二つの名前',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle first = new Turtle(2, 2);
    Turtle alias = first;
    Turtle other = new Turtle(4, 2);
    first.前に進む();
    alias.右を向く();
    first.前に進む();
    other.左を向く();
    other.前に進む();
    alias.後に戻る();
    first.左を向く();
    alias.前に進む();
    other.後に戻る();
  }
}`,
  },
  challengeII1SwapHandles: {
    generation: generation.arrays,
    title: '名前を交換した後の進路',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle left = new Turtle(2, 2);
    Turtle right = new Turtle(4, 2);
    left.右を向く();
    right.左を向く();
    Turtle saved = left;
    left = right;
    right = saved;
    left.前に進む();
    right.後に戻る();
    left.右を向く();
    right.左を向く();
    left.前に進む();
    right.前に進む();
  }
}`,
  },
  challengeII1RowAlias: {
    generation: generation.arrays,
    title: '配列の中の亀と別名',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(2, 2);
    Turtle b = new Turtle(4, 2);
    Turtle[] pair = {a, b};
    Turtle selected = pair[1];
    selected.左を向く();
    pair[1].前に進む();
    pair[0].前に進む();
    selected.右を向く();
    pair[1].前に進む();
    a.右を向く();
    a.前に進む();
    b.後に戻る();
  }
}`,
  },
  challengeII1ReplaceSlot: {
    generation: generation.arrays,
    title: '入れ替えた要素と残った別名',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle old = new Turtle(2, 2);
    Turtle replacement = new Turtle(4, 2);
    Turtle[] slots = {old, replacement};
    Turtle held = slots[0];
    slots[0] = replacement;
    held.前に進む();
    slots[0].左を向く();
    slots[0].前に進む();
    held.右を向く();
    old.前に進む();
    replacement.右を向く();
    slots[1].前に進む();
  }
}`,
  },
  challengeII1DetachAlias: {
    generation: generation.arrays,
    title: '別名の付け替え',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle first = new Turtle(2, 2);
    Turtle second = new Turtle(4, 2);
    Turtle active = first;
    active.前に進む();
    active.右を向く();
    active = second;
    active.左を向く();
    active.前に進む();
    first.後に戻る();
    second.右を向く();
    active.前に進む();
    first.左を向く();
  }
}`,
  },
  challengeII1BlockedLane: {
    generation: generation.arrays,
    title: '隣の亀が動くと通れる',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle walker = new Turtle(2, 2);
    Turtle blocker = new Turtle(2, 3);
    if (walker.前に進めるか()) {
      walker.前に進む();
    }
    blocker.右を向く();
    blocker.前に進む();
    if (walker.前に進めるか()) {
      walker.前に進む();
    }
    walker.左を向く();
    walker.前に進む();
    blocker.左を向く();
    blocker.前に進む();
    walker.右を向く();
    walker.前に進む();
  }
}`,
  },
  challengeII1RepeatedEntry: {
    generation: generation.arrays,
    title: '同じ亀が二つの要素にある',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle shared = new Turtle(2, 2);
    Turtle separate = new Turtle(4, 2);
    Turtle[] turns = {shared, shared, separate};
    turns[0].右を向く();
    turns[1].右を向く();
    shared.前に進む();
    turns[2].左を向く();
    separate.前に進む();
    turns[0].左を向く();
    shared.前に進む();
    separate.右を向く();
    separate.前に進む();
  }
}`,
  },
  challengeII1PassReference: {
    generation: generation.arrays,
    title: 'メソッドへ渡した亀',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(2, 2);
    Turtle b = new Turtle(4, 2);
    draw(a);
    b.左を向く();
    draw(b);
    a.後に戻る();
    b.右を向く();
    a.左を向く();
    a.前に進む();
  }
  static void draw(Turtle t) {
    t.前に進む();
    t.右を向く();
    t.前に進む();
  }
}`,
  },
  challengeII1KeepOriginal: {
    generation: generation.arrays,
    title: '元の参照を残して新しい亀へ',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle current = new Turtle(2, 2);
    Turtle original = current;
    current.前に進む();
    current = new Turtle(4, 2);
    current.左を向く();
    current.前に進む();
    original.右を向く();
    original.前に進む();
    current.右を向く();
    current.前に進む();
    original.左を向く();
    original.前に進む();
  }
}`,
  },
  challengeII1ParameterRebind: {
    generation: generation.arrays,
    title: '引数の付け替えは呼び出し元へ戻らない',
    program: `public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle(2, 2);
    Turtle b = new Turtle(4, 2);
    shift(a, b);
    a.前に進む();
    b.後に戻る();
    a.右を向く();
    a.前に進む();
    b.左を向く();
    b.前に進む();
  }
  static void shift(Turtle selected, Turtle other) {
    selected.右を向く();
    selected = other;
    selected.左を向く();
    selected.前に進む();
  }
}`,
  },
} as const;
