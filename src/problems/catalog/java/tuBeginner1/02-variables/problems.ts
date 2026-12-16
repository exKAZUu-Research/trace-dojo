import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  square1: {
    title: '図形を描こう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
    }
}`,
  },
  square2: {
    title: '図形を描こう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle(<1-5>, <1-4>);
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
    }
}`,
  },
  square3: {
    title: '図形を描こう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle(<2-5>, <2-5>);
        亀.前に進む();
        亀.左を向く();
        亀.前に進む();
        亀.左を向く();
        亀.前に進む();
        亀.左を向く();
        亀.前に進む();
    }
}`,
  },
  square4: {
    title: '図形を描こう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.前に進む();
    }
}`,
  },
  variable: {
    title: '変数を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        int x = <1-5>;
        Turtle 亀 = new Turtle(x, <1-5>);
        亀.前に進む();
    }
}`,
  },
  variable2: {
    title: '変数を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        int a = <2-6>;
        a = a - 1;
        Turtle 亀 = new Turtle(<1-5>, a);
        亀.前に進む();
    }
}`,
  },
  variable3: {
    title: '変数を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        int x = <1-4>;
        x = x + 1;
        int y = x + 1;
        Turtle 亀 = new Turtle(x, y);
        亀.前に進む();
    }
}`,
  },
  variable4: {
    title: '変数を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        int b = <1-4>;
        b = b + 1;
        int a = b - 2;
        Turtle 亀 = new Turtle(a + 1, b);
        亀.前に進む();
    }
}`,
  },
  variable5: {
    title: '変数を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        int x = <1-5>;
        x--;
        int y = x * 2;
        y /= 3;
        Turtle 亀 = new Turtle(x + 1, y + 1);
        亀.前に進む();
    }
}`,
  },
  variable6: {
    title: '変数を使おう(6)',
    program: `public class Main {
    public static void main(String[] args) {
        int a = <1-3>;
        int b = a * 2;
        int c = b - 2;
        Turtle 亀 = new Turtle(c, b);
        亀.前に進む();
    }
}`,
  },
  variable7: {
    title: '変数を使おう(7)',
    program: `public class Main {
    public static void main(String[] args) {
        int x = <0-2>;
        int y = (x * 2) + 1;
        int z = (y * 2) + (x / 2);
        x = z / 3;
        Turtle 亀 = new Turtle(x, y);
        亀.前に進む();
    }
}`,
  },
  variable8: {
    title: '変数を使おう(8)',
    program: `public class Main {
    public static void main(String[] args) {
        int x = <0-2>;
        int y = (x * 3) + 2;
        int z = (y * 2) - (x * 3);
        x = (z / 4) % 7;
        y = (x + y) % 7;
        Turtle 亀 = new Turtle(x, y);
        亀.後に戻る();
    }
}`,
  },
  variable9: {
    title: '変数を使おう(9)',
    program: `public class Main {
    public static void main(String[] args) {
        int x = <0-3>;
        int y = (x * 4) + 3;
        int z = (y * 3) - (x * 2);
        x = ((z / 5) + x) % 7;
        y = ((x * 2) + y) % 7;
        Turtle 亀 = new Turtle(x, y);
        亀.前に進む();
    }
}`,
  },
  variable10: {
    title: '変数を使おう(10)',
    program: `public class Main {
    public static void main(String[] args) {
        int x = <0-3>;
        int y = (x * 5) + 4;
        int z = (y * 2) - (x * 3);
        int w = (z + x) % 5;
        x = ((z / 6) + w) % 7;
        y = ((x * 3) + y) % 7;
        Turtle 亀 = new Turtle(x, y);
        亀.前に進む();
    }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner1L2CoordinateRead',
    '座標の値を読む',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        int value = ${variant};
        Turtle t = new Turtle(value, 1);
        t.右を向く();
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L2UpdateAfterCreation',
    '値を一度増やす',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        int value = ${variant};
        Turtle t = new Turtle(value, 1);
        value++;
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L2ReadExpression',
    '値から計算する',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(${variant}, 1);
        int value = ${variant};
        int next = value + 1;
    }
}
`
  ),

  challengeI2SnapshotCoordinates: {
    generation: generation.variables,
    title: '写してから変える座標',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 1;
        int y = x;
        x += 2;
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.後に戻る();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI2CoordinateExchange: {
    generation: generation.variables,
    title: '座標を入れ替える',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 1;
        int y = 3;
        int saved = x;
        x = y;
        y = saved;
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  challengeI2OverwrittenCandidate: {
    generation: generation.variables,
    title: '残された候補',
    program: `public class Main {
    public static void main(String[] args) {
        int candidate = 2;
        int saved = candidate + 1;
        candidate *= 2;
        candidate = saved - 2;
        Turtle t = new Turtle(candidate, saved);
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeI2RemainderSplit: {
    generation: generation.variables,
    title: '商と余りの座標',
    program: `public class Main {
    public static void main(String[] args) {
        int total = 11;
        int x = total / 3;
        int y = total % 3;
        total -= x;
        Turtle t = new Turtle(x, y);
        t.左を向く();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  challengeI2ConstructionSnapshot: {
    generation: generation.variables,
    title: '作った後の座標',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 2;
        int y = 1;
        Turtle t = new Turtle(x, y);
        x += 2;
        y = x;
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI2DependencyDiamond: {
    generation: generation.variables,
    title: '合流する計算',
    program: `public class Main {
    public static void main(String[] args) {
        int base = 2;
        int left = base + 1;
        int right = base * 2;
        int x = right - left;
        int y = right / base;
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeI2SequentialAssignment: {
    generation: generation.variables,
    title: '順に代入する座標',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 1;
        int y = 3;
        x = y - 1;
        y = x + 1;
        Turtle t = new Turtle(x, y);
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.左を向く();
    }
}`,
  },
  challengeI2DivisionTiming: {
    generation: generation.variables,
    title: '割る順番',
    program: `public class Main {
    public static void main(String[] args) {
        int n = 5;
        int x = n / 2;
        x += 1;
        int y = (n + 1) / 2;
        Turtle t = new Turtle(x, y);
        t.左を向く();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeI2CompoundDependency: {
    generation: generation.variables,
    title: '更新した値を使う',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 1;
        int y = 6;
        x += 2;
        y -= x;
        x--;
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  challengeI2RetainedHistory: {
    generation: generation.variables,
    title: '戻した値と保存した値',
    program: `public class Main {
    public static void main(String[] args) {
        int value = 1;
        value += 3;
        int saved = value;
        value -= 3;
        Turtle t = new Turtle(value, saved);
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
} as const;
