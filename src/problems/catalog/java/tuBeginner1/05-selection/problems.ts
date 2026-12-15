import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  elseIf1: {
    title: 'else if文を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <4-6>; i++) {
            if (i < 2)
                t.前に進む();
            else if (i == 2)
                t.左を向く();
            else
                t.後に戻る();
        }
    }
}`,
  },
  elseIf2: {
    title: 'else if文を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <5-7>; i++) {
            if (i % 4 == 0)
                t.前に進む();
            else if (i % 4 == 1)
                t.右を向く();
            else if (i % 4 == 2)
                t.前に進む();
            else
                t.左を向く();
        }
    }
}`,
  },
  elseIf3: {
    title: 'else if文を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < 7; i++) {
            if (i < 2)
                t.前に進む();
            else if (i == 2)
                t.左を向く();
            else if (i == <4-5>)
                t.右を向く();
            else
                t.後に戻る();
        }
    }
}`,
  },
  elseIf4: {
    title: 'else if文を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <6-7>; i++) {
            if (i % 5 == 0)
                t.前に進む();
            else if (i % 5 == 1)
                t.左を向く();
            else if (i % 5 == 2)
                t.後に戻る();
            else
                t.右を向く();
        }
    }
}`,
  },
  elseIf5: {
    title: 'else if文を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <7-8>; i++) {
            if (i % 5 == 1)
                t.右を向く();
            else if (i % 5 == 3)
                t.左を向く();
            else
                t.前に進む();
        }
    }
}`,
  },
  switch1: {
    title: 'switch文を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <5-7>; i++) {
            switch (i) {
                case 0: case 1:
                    t.前に進む(); break;
                case 2:
                    t.左を向く(); break;
                default:
                    t.後に戻る(); break;
            }
        }
    }
}`,
  },
  switch2: {
    title: 'switch文を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <5-7>; i++) {
            switch (i % 4) {
                case 1:
                    t.右を向く(); break;
                case 3:
                    t.左を向く(); break;
                default:
                    t.前に進む(); break;
            }
        }
    }
}`,
  },
  switch3: {
    title: 'switch文を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < <6-7>; i++) {
            switch (i) {
                case 0:
                case 1:
                    t.前に進む();
                    break;
                case 2:
                    t.左を向く();
                    break;
                case 4:
                case 5:
                    t.右を向く();
                    break;
                default:
                    t.後に戻る();
            }
        }
    }
}`,
  },
  switch4: {
    title: 'switch文を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <7-8>; i++) {
            switch (i % 5) {
                case 0:
                    t.左を向く();
                    break;
                case 1:
                    t.後に戻る();
                    break;
                case 2:
                    t.右を向く();
                    break;
                default:
                    t.前に進む();
            }
        }
    }
}`,
  },
  switch5: {
    title: 'switch文を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        for (int i = 0; i < <9-10>; i++) {
            switch (i % 6) {
                case 0:
                    t.左を向く();
                    break;
                case 1:
                case 2:
                    t.後に戻る();
                    break;
                case 3:
                    t.右を向く();
                    break;
                default:
                    t.前に進む();
            }
        }
    }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner1L5EitherDirection',
    '二つの向きから選ぶ',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int value = ${variant};
        if (value > 1) {
            t.右を向く();
        } else {
            t.左を向く();
        }
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L5ThreeChoices',
    '三つの動作から選ぶ',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int value = ${variant};
        if (value == 1) {
            t.前に進む();
        } else if (value == 2) {
            t.右を向く();
        } else {
            t.後に戻る();
        }
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L5SingleSwitch',
    '番号で動作を選ぶ',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int value = ${variant};
        switch (value) {
            case 1:
                t.左を向く();
                break;
            case 2:
                t.後に戻る();
                break;
            default:
                t.右を向く();
                break;
        }
    }
}
`
  ),

  challengeI5OverlappingRanges: {
    generation: generation.selection,
    title: '重なる条件',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int n = 1; n < 4; n++) {
            if (n < 3) {
                t.前に進む();
            } else if (n < 4) {
                t.右を向く();
            } else {
                t.後に戻る();
            }
        }
        t.前に進む();
    }
}`,
  },
  challengeI5DescendingCategories: {
    generation: generation.selection,
    title: '減りながら分岐',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int n = 3; n > 0; n--) {
            if (n > 2) {
                t.前に進む();
                t.右を向く();
            } else if (n == 2) {
                t.前に進む();
            } else {
                t.左を向く();
                t.前に進む();
            }
        }
    }
}`,
  },
  challengeI5ComputedSelector: {
    generation: generation.selection,
    title: '計算した番号で選ぶ',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int total = 0;
        for (int i = 1; i < 4; i++) {
            total += i;
            switch (total % 3) {
                case 0:
                    t.前に進む();
                    break;
                default:
                    t.右を向く();
                    break;
            }
        }
    }
}`,
  },
  challengeI5GroupedState: {
    generation: generation.selection,
    title: 'まとめられた番号',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 0;
        for (int n = 1; n < 4; n++) {
            switch (n) {
                case 1:
                case 3:
                    x++;
                    break;
                default:
                    x += 2;
                    break;
            }
        }
        Turtle t = new Turtle(x, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI5DefaultTransition: {
    generation: generation.selection,
    title: '既定から次の状態へ',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int state = 4;
        for (int i = 0; i < 2; i++) {
            switch (state) {
                case 1:
                    t.前に進む();
                    break;
                default:
                    state = 1;
                    t.右を向く();
                    break;
            }
        }
        t.前に進む();
    }
}`,
  },
  challengeI5CaseSequence: {
    generation: generation.selection,
    title: '一つのケースの二命令',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int n = 0; n < 2; n++) {
            switch (n) {
                case 0:
                    t.前に進む();
                    t.左を向く();
                    break;
                default:
                    t.後に戻る();
                    t.右を向く();
                    break;
            }
        }
        t.前に進む();
    }
}`,
  },
  challengeI5SwitchThenCondition: {
    generation: generation.selection,
    title: '選んだ後に判定',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int state = 0;
        for (int i = 0; i < 2; i++) {
            switch (i) {
                case 0:
                    state = 1;
                    break;
                default:
                    state = 2;
                    break;
            }
            if (state == 1) {
                t.右を向く();
            }
            t.前に進む();
        }
    }
}`,
  },
  challengeI5AssignmentPriority: {
    generation: generation.selection,
    title: '先に成立する条件',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 1;
        int n = 2;
        if (n <= 2) {
            x += n;
        } else if (n == 2) {
            x = 1;
        } else {
            x = 4;
        }
        int y = x - 1;
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeI5NestedSelection: {
    generation: generation.selection,
    title: 'ケースの中の判定',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 3; i++) {
            switch (i % 2) {
                case 0:
                    if (i == 0) {
                        t.右を向く();
                    } else {
                        t.左を向く();
                    }
                    break;
                default:
                    t.前に進む();
                    break;
            }
            t.前に進む();
        }
    }
}`,
  },
  challengeI5StateCycle: {
    generation: generation.selection,
    title: '巡る状態',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int state = 0;
        for (int i = 0; i < 3; i++) {
            switch (state) {
                case 0:
                    t.前に進む();
                    state = 2;
                    break;
                case 2:
                    t.右を向く();
                    state = 1;
                    break;
                default:
                    t.前に進む();
                    state = 0;
                    break;
            }
        }
    }
}`,
  },
} as const;
