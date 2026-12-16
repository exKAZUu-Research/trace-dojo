import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  method1: {
    title: 'メソッドを使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        二歩前に進める(t);
        t.右を向く();
        三歩前に進める(t);
    }
    static void 二歩前に進める(Turtle t) {
        t.前に進む();
        t.前に進む();
    }
    static void 三歩前に進める(Turtle t) {
        t.前に進む();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  method2: {
    title: 'メソッドを使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        二歩前に進める(t);
        後ろを向く(t);
        t.前に進む();
    }
    static void 二歩前に進める(Turtle t) {
        t.前に進む();
        t.前に進む();
    }
    static void 後ろを向く(Turtle t) {
        t.右を向く();
        t.右を向く();
    }
}`,
  },
  method3: {
    title: 'メソッドを使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        N歩前に進める(t, <3-4>);
        t.右を向く();
        N歩前に進める(t, 2);
    }

    static void N歩前に進める(Turtle t, int n) {
        for (int i = 0; i < n; i++) {
            t.前に進む();
        }
    }
}`,
  },
  method4: {
    title: 'メソッドを使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        二歩前に進める(t);
        t.右を向く();
        四歩前に進める(t);
    }
    static void 二歩前に進める(Turtle t) {
        t.前に進む();
        t.前に進む();
    }
    static void 四歩前に進める(Turtle t) {
        二歩前に進める(t);
        二歩前に進める(t);
    }
}`,
  },
  method5: {
    title: 'メソッドを使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        正方形を描く(t);
        t.後に戻る();
        t.後に戻る();
        正方形を描く(t);
    }
    static void 正方形を描く(Turtle t) {
        for (int i = 0; i < 3; i++) {
            t.前に進む();
            t.右を向く();
        }
    }
}`,
  },
  return1: {
    title: 'return文を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        int x = 二倍する(<2-3>);
        N歩前に進める(t, x);
    }
    static void N歩前に進める(Turtle t, int n) {
        for (int i = 0; i < n; i++) {
            t.前に進む();
        }
    }
    static int 二倍する(int a) {
        return a * 2;
    }
}`,
  },
  return2: {
    title: 'return文を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        int x = 二倍する(2);
        N歩前に進める(t, x);
        t.右を向く();
        x = 二倍する(x - 1);
        N歩前に進める(t, x);
    }
    static void N歩前に進める(Turtle t, int n) {
        for (int i = 0; i < n; i++) {
            t.前に進む();
        }
    }
    static int 二倍する(int a) {
        return a * 2;
    }
}`,
  },
  return3: {
    title: 'return文を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        N歩前に進める(t, 加算する(1, 1));
        N歩前に進める(t, 加算する(1, 2));
    }
    static void N歩前に進める(Turtle t, int n) {
        for (int i = 0; i < n; i++) {
            t.前に進む();
        }
    }
    static int 加算する(int a, int b) {
        return a + b;
    }
}`,
  },
  return4: {
    title: 'return文を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <3-4>; i++) {
            if (偶数か(i)) {
                t.右を向く();
                二歩前に進める(t);
            } else {
                二歩前に進める(t);
                t.右を向く();
                t.右を向く();
            }
        }
    }
    static void 二歩前に進める(Turtle t) {
        t.前に進む();
        t.前に進む();
    }
    static boolean 偶数か(int a) {
        return a % 2 == 0;
    }
}`,
  },
  return5: {
    title: 'return文を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < 3; i++) {
            for (int j = 0; j < 3; j++) {
                if (等しいか(i, j))
                    t.右を向く();
                else
                    二歩前に進める(t);
            }
            t.左を向く();
        }
    }
    static void 二歩前に進める(Turtle t) {
        t.前に進む();
        t.前に進む();
    }
    static boolean 等しいか(int a, int b) {
        return a == b;
    }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner1L7LocalHelper',
    '引数なしで呼び出す',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        place();
    }
    static void place() {
        Turtle t = new Turtle(${variant}, 1);
        t.右を向く();
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L7CoordinateParameter',
    '一つの値を渡す',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        place(${variant});
    }
    static void place(int x) {
        Turtle t = new Turtle(x, 1);
        t.左を向く();
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L7SimpleReturn',
    '戻り値を受け取る',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int result = next(${variant});
    }
    static int next(int value) {
        return value + 1;
    }
}
`
  ),

  challengeI7ValueSnapshot: {
    generation: generation.methods,
    title: '引数に渡した値',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        int n = 1;
        advance(t, n);
        for (int i = 0; i < n; i++) {
            t.前に進む();
        }
        t.右を向く();
        t.前に進む();
    }
    static void advance(Turtle t, int n) {
        n++;
        for (int j = 0; j < n; j++) {
            t.前に進む();
        }
    }
}`,
  },
  challengeI7ObjectMutation: {
    generation: generation.methods,
    title: '渡した亀の向き',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        corner(t);
        t.前に進む();
        corner(t);
        t.後に戻る();
    }
    static void corner(Turtle t) {
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeI7ReturnedBudget: {
    generation: generation.methods,
    title: '返された残り',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        int remaining = consume(t, 3);
        t.右を向く();
        for (int i = 0; i < remaining; i++) {
            t.前に進む();
        }
    }
    static int consume(Turtle t, int budget) {
        t.前に進む();
        budget--;
        return budget;
    }
}`,
  },
  challengeI7EarlyReturnGuard: {
    generation: generation.methods,
    title: 'すぐ戻る呼び出し',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        guarded(t, 0);
        t.右を向く();
        guarded(t, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
    static void guarded(Turtle t, int enabled) {
        if (enabled == 0) {
            return;
        }
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI7ArgumentOrder: {
    generation: generation.methods,
    title: '二つの引数の順番',
    program: `public class Main {
    public static void main(String[] args) {
        int x = difference(5, 2);
        int y = difference(x, 1);
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
    static int difference(int left, int right) {
        int result = left - right;
        return result;
    }
}`,
  },
  challengeI7NestedComposition: {
    generation: generation.methods,
    title: '戻り値を次の呼び出しへ',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        travel(t, 3);
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
    static void travel(Turtle t, int request) {
        int count = reduce(request);
        for (int i = 0; i < count; i++) {
            t.前に進む();
        }
    }
    static int reduce(int n) {
        return n - 1;
    }
}`,
  },
  challengeI7ReturnSkipsSuffix: {
    generation: generation.methods,
    title: '途中で戻るメソッド',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        visit(t, 1);
        t.右を向く();
        visit(t, 2);
        t.前に進む();
        t.左を向く();
    }
    static void visit(Turtle t, int n) {
        t.前に進む();
        if (n == 1) {
            return;
        }
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeI7LocalShadow: {
    generation: generation.methods,
    title: '同じ名前の別の変数',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        int count = 1;
        localWalk(t);
        t.右を向く();
        for (int i = 0; i < count; i++) {
            t.前に進む();
        }
    }
    static void localWalk(Turtle t) {
        int count = 2;
        for (int j = 0; j < count; j++) {
            t.前に進む();
        }
        count = 0;
    }
}`,
  },
  challengeI7PredicateAction: {
    generation: generation.methods,
    title: '判定を返すメソッド',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 1; i < 4; i++) {
            boolean turn = reaches(i, 2);
            if (turn) {
                t.右を向く();
            } else {
                t.前に進む();
            }
        }
        t.後に戻る();
    }
    static boolean reaches(int value, int target) {
        return value == target;
    }
}`,
  },
  challengeI7CarriedReturn: {
    generation: generation.methods,
    title: '戻り値をもう一度渡す',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        int count = next(1);
        count = next(count);
        for (int i = 0; i < count; i++) {
            t.前に進む();
        }
        t.左を向く();
        t.前に進む();
    }
    static int next(int n) {
        int result = n + 1;
        return result;
    }
}`,
  },
} as const;
