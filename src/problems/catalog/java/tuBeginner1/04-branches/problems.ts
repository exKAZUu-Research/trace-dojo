import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  doubleLoop1: {
    title: '二重ループ(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <2-3>; i++) {
            for (int j = 0; j < <2-3>; j++) {
                t.前に進む();
            }
            t.右を向く();
        }
    }
}`,
  },
  doubleLoop2: {
    title: '二重ループ(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.右を向く();
        for (int i = 0; i < <2-3>; i++) {
            for (int j = 0; j < <2-3>; j++) {
                t.前に進む();
            }
            t.左を向く();
        }
    }
}`,
  },
  doubleLoop3: {
    title: '二重ループ(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = <3-4>; i > 0; i--) {
            for (int j = 0; j < i; j++) {
                t.前に進む();
            }
            t.右を向く();
        }
    }
}`,
  },
  doubleLoop4: {
    title: '二重ループ(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 3; i > 0; i--) {
            int j = i;
            while (j >= 0) {
                t.前に進む();
                j--;
            }
            t.右を向く();
        }
    }
}`,
  },
  doubleLoop5: {
    title: '二重ループ(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <3-4>; i++) {
            for (int j = <0-1>; j <= i; j++) {
                t.前に進む();
            }
            t.右を向く();
            for (int k = <0-1>; k < i; k++) {
                t.前に進む();
            }
            t.左を向く();
        }
    }
}`,
  },
  if1: {
    title: 'if文を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <7-9>; i++) {
            t.前に進む();
            if (i % 3 == 2) {
                t.右を向く();
            }
        }
    }
}`,
  },
  if2: {
    title: 'if文を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(<1-2>, <1-2>);
        t.右を向く();
        for (int i = 0; i < <6-8>; i++) {
            t.前に進む();
            if (i % 3 == 1) {
                t.左を向く();
            }
        }
    }
}`,
  },
  if3: {
    title: 'if文を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <4-5>; i++) {
            t.前に進む();
            if (i % 2 == 0) {
                t.右を向く();
            } else {
                t.左を向く();
            }
        }
    }
}`,
  },
  if4: {
    title: 'if文を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <4-5>; i++) {
            t.前に進む();
            if (i % 3 == 0) {
                t.右を向く();
            } else {
                t.左を向く();
            }
        }
    }
}`,
  },
  if5: {
    title: 'if文を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <3-4>; i++) {
            for (int j = 0; j < <2-3>; j++) {
                if (j % 2 == 0) {
                    t.前に進む();
                } else {
                    t.右を向く();
                }
            }
            t.前に進む();
            t.左を向く();
        }
    }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner1L4SingleChoice',
    '条件で向きを変える',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(1, 1);
        int value = ${variant};
        if (value > 1) {
            t.右を向く();
        }
        t.前に進む();
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L4UpdatedChoice',
    '更新後の値で選ぶ',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(1, 1);
        int value = ${variant};
        value--;
        if (value == 2) {
            t.右を向く();
        }
        t.前に進む();
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L4NestedTurns',
    '二重の繰り返し',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(1, 1);
        for (int row = 0; row < ${['1', '2', '2'][variant - 1]}; row++) {
            for (int column = 0; column < ${['2', '1', '2'][variant - 1]}; column++) {
                t.右を向く();
            }
        }
    }
}
`
  ),

  challengeI4InnerCountdown: {
    generation: generation.branches,
    title: '内側で数え直す',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(3, 3);
        for (int i = 0; i < 2; i++) {
            for (int j = 1; j > 0; j--) {
                t.後に戻る();
            }
            t.右を向く();
        }
        t.前に進む();
    }
}`,
  },
  challengeI4EmptyInnerPass: {
    generation: generation.branches,
    title: '空の内側ループ',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 2; i++) {
            for (int j = 0; j < i; j++) {
                t.前に進む();
            }
            t.右を向く();
        }
        t.後に戻る();
    }
}`,
  },
  challengeI4GridAccumulator: {
    generation: generation.branches,
    title: '二重ループの合計',
    program: `public class Main {
    public static void main(String[] args) {
        int sum = 0;
        for (int i = 0; i < 2; i++) {
            for (int j = 0; j < 2; j++) {
                sum += i + j;
            }
        }
        Turtle t = new Turtle(sum, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI4InnerAlternation: {
    generation: generation.branches,
    title: '内側の番号で分ける',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(3, 3);
        for (int i = 0; i < 2; i++) {
            for (int j = 0; j < 2; j++) {
                if (j == 0) {
                    t.前に進む();
                } else {
                    t.後に戻る();
                }
            }
            t.右を向く();
        }
    }
}`,
  },
  challengeI4DependentStart: {
    generation: generation.branches,
    title: '外側から始まる番号',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 2; i++) {
            for (int j = i; j < 2; j++) {
                t.前に進む();
            }
            t.右を向く();
        }
        t.後に戻る();
    }
}`,
  },
  challengeI4UpdatedCondition: {
    generation: generation.branches,
    title: '更新してから判定',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(3, 2);
        int n = 0;
        for (int i = 0; i < 3; i++) {
            n++;
            if (n < 2) {
                t.右を向く();
            } else {
                t.前に進む();
            }
        }
    }
}`,
  },
  challengeI4IndependentConditions: {
    generation: generation.branches,
    title: '二つの判定',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int state = 0;
        for (int i = 0; i < 2; i++) {
            if (state == 0) {
                state = 1;
                t.右を向く();
            }
            if (state == 1) {
                t.前に進む();
            }
        }
    }
}`,
  },
  challengeI4NestedConditions: {
    generation: generation.branches,
    title: '内側まで進む判定',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 3; i++) {
            if (i > 0) {
                if (i == 1) {
                    t.右を向く();
                } else {
                    t.前に進む();
                }
            }
            t.前に進む();
        }
    }
}`,
  },
  challengeI4BranchAssignment: {
    generation: generation.branches,
    title: '分岐で変わる値',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 1;
        for (int i = 0; i < 2; i++) {
            if (i == 0) {
                x += 2;
            } else {
                x--;
            }
        }
        Turtle t = new Turtle(x, 2);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI4LaggedState: {
    generation: generation.branches,
    title: '一つ前の値で判定',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int previous = 0;
        for (int i = 1; i < 4; i++) {
            if (previous == 1) {
                t.右を向く();
            } else {
                t.前に進む();
            }
            previous = i;
        }
    }
}`,
  },
} as const;
