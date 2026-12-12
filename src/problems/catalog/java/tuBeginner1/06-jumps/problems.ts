import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  break1: {
    title: 'break文を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        while (true) {
            if (!t.前に進めるか()) break;
            t.前に進む();
        }
    }
}`,
  },
  break2: {
    title: 'break文を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(<3-4>, <3-4>);
        while (true) {
            if (!t.前に進めるか()) break;
            t.前に進む();
            t.右を向く();

            if (!t.前に進めるか()) break;
            t.前に進む();
            t.左を向く();
        }
    }
}`,
  },
  break3: {
    title: 'break文を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(<4-6>, <4-6>);
        for (int i = 0; i < 4; i++) {
            for (;;) {
                t.前に進む();
                if (!t.前に進めるか()) break;
            }
            t.右を向く();
        }
    }
}`,
  },
  break4: {
    title: 'break文を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(<3-5>, <3-5>);
        for (int i = 0; i < 3; i++) {
            while (true) {
                if (!t.前に進めるか()) break;
                t.前に進む();
            }
            t.左を向く();
        }
    }
}`,
  },
  break5: {
    title: 'break文を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(<4-6>, <4-6>);
        for (int i = 0; i < 3; i++) {
            for (int j = 0; j < 6; j++) {
                if (!t.前に進めるか()) break;
                t.前に進む();
                if (j % 3 == 0) {
                    t.左を向く();
                } else {
                    t.右を向く();
                }
            }
            t.右を向く();
        }
    }
}`,
  },
  continue1: {
    title: 'continue文を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <3-5>; i++) {
            if (i == 0) {
                continue;
            }
            t.前に進む();
        }
    }
}`,
  },
  continue2: {
    title: 'continue文を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <5-7>; i++) {
            if (i % <2-3> == 1) {
                t.右を向く();
                continue;
            }
            t.前に進む();
        }
    }
}`,
  },
  continue3: {
    title: 'continue文を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < 2; i++) {
            for (int j = i * 4; j < 8; j++) {
                if (j % 4 == 1) {
                    t.右を向く(); continue;
                } else if (j % 4 == 3) {
                    t.左を向く(); continue;
                }
                t.前に進む();
            }
            t.左を向く();
        }
    }
}`,
  },
  continue4: {
    title: 'continue文を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < 3; i++) {
            for (int j = i; j < 6; j++) {
                if (j % 2 == 0) {
                    t.右を向く(); continue;
                }
                if (t.前に進めるか()) {
                    t.前に進む();
                }
            }
            t.左を向く();
        }
    }
}`,
  },
  continue5: {
    title: 'continue文を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < 3; i++) {
            for (int j = i + 1; j < 6; j++) {
                if (j % 4 == 0) {
                    t.左を向く(); continue;
                } else if (j % 3 == 2) {
                    t.右を向く(); continue;
                }
                if (t.前に進めるか()) {
                    t.前に進む();
                }
            }
        }
    }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner1L6StopBeforeTurn',
    '途中で繰り返しを終える',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 1; i <= 3; i++) {
            if (i == ${variant}) {
                break;
            }
            t.右を向く();
        }
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L6SkipTurn',
    '残りの動作を飛ばす',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 1; i <= ${variant}; i++) {
            t.前に進む();
            if (i == 1) {
                continue;
            }
            t.右を向く();
        }
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L6ContinueUpdate',
    '飛ばした後も回数を増やす',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int i = 0;
        for (; i < ${variant}; i++) {
            if (i < 1) {
                continue;
            }
            t.右を向く();
        }
    }
}
`
  ),

  challengeI6ThresholdBreak: {
    generation: generation.jumps,
    title: '合計が届いたら終了',
    program: `public class Main {
    public static void main(String[] args) {
        int sum = 0;
        for (int i = 1; i < 5; i++) {
            sum += i;
            if (sum >= 3) {
                break;
            }
        }
        Turtle t = new Turtle(sum, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI6BreakBeforeAction: {
    generation: generation.jumps,
    title: '進む前に終了',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        for (int i = 0; i < 4; i++) {
            if (i == 2) {
                break;
            }
            t.前に進む();
        }
        t.右を向く();
        t.前に進む();
        t.左を向く();
    }
}`,
  },
  challengeI6BreakAfterAction: {
    generation: generation.jumps,
    title: '進んだ後に終了',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        for (int i = 0; i < 4; i++) {
            t.前に進む();
            if (i == 1) {
                break;
            }
        }
        t.後に戻る();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI6InnerBreak: {
    generation: generation.jumps,
    title: '内側だけを抜ける',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 2; i++) {
            for (int j = 0; j < 3; j++) {
                t.前に進む();
                if (j == i) {
                    break;
                }
            }
            t.右を向く();
        }
    }
}`,
  },
  challengeI6SkippedSum: {
    generation: generation.jumps,
    title: '加えない回',
    program: `public class Main {
    public static void main(String[] args) {
        int sum = 0;
        for (int i = 1; i < 4; i++) {
            if (i == 2) {
                continue;
            }
            sum += i;
        }
        Turtle t = new Turtle(sum, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI6ProgressBeforeContinue: {
    generation: generation.jumps,
    title: '先に減らして次へ',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        int remaining = 3;
        while (remaining > 0) {
            remaining--;
            if (remaining == 1) {
                continue;
            }
            t.前に進む();
        }
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI6SkipThenStop: {
    generation: generation.jumps,
    title: '飛ばしてから止める',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        for (int i = 0; i < 5; i++) {
            if (i == 1) {
                continue;
            }
            if (i == 3) {
                break;
            }
            t.前に進む();
        }
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI6GuardedExit: {
    generation: generation.jumps,
    title: '壁で向きを変えて終了',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 4);
        for (int i = 0; i < 4; i++) {
            if (!t.前に進めるか()) {
                t.右を向く();
                break;
            }
            t.前に進む();
        }
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI6InnerContinue: {
    generation: generation.jumps,
    title: '内側の一回を飛ばす',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 2; i++) {
            for (int j = 0; j < 2; j++) {
                if (j == i) {
                    continue;
                }
                t.前に進む();
            }
            t.右を向く();
        }
    }
}`,
  },
  challengeI6SwitchAndLoopExit: {
    generation: generation.jumps,
    title: '二つのbreak',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 4; i++) {
            switch (i) {
                case 0:
                    t.右を向く();
                    break;
                default:
                    t.前に進む();
                    break;
            }
            if (i == 2) {
                break;
            }
            t.左を向く();
        }
    }
}`,
  },
} as const;
