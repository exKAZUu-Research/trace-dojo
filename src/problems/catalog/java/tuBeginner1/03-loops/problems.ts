import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  while1: {
    title: 'while文を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        int i = 0;
        while (i < <3-5>) {
            亀.前に進む();
            i++;
        }
    }
}`,
  },
  while2: {
    title: 'while文を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle(<0-1>, <0-1>);
        int i = <1-2>;
        while (i < <4-6>) {
            亀.前に進む();
            i++;
        }
    }
}`,
  },
  while3: {
    title: 'while文を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        int i = 0;
        while (i < <2-3>) {
            i++;
            亀.前に進む();
            亀.右を向く();
        }
    }
}`,
  },
  while4: {
    title: 'while文を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle(<0-1>, <0-1>);
        亀.右を向く();
        int i = <1-2>;
        while (i < <4-5>) {
            亀.前に進む();
            亀.前に進む();
            亀.左を向く();
            i++;
        }
    }
}`,
  },
  while5: {
    title: 'while文を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        int i = <1-2>;
        while (i < <3-4>) {
            亀.前に進む();
            亀.右を向く();
            亀.前に進む();
            亀.左を向く();
            i++;
        }
    }
}`,
  },
  for1: {
    title: 'for文を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        for (int i = 0; i < <3-5>; i++) {
            亀.前に進む();
        }
    }
}`,
  },
  for2: {
    title: 'for文を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle(<1-2>, <1-2>);
        for (int i = <1-2>; i < <4-6>; i++) {
            亀.前に進む();
        }
    }
}`,
  },
  for3: {
    title: 'for文を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        int i = 0;
        for (; i < <2-3>;) {
            亀.前に進む();
            亀.右を向く();
            i++;
        }
    }
}`,
  },
  for4: {
    title: 'for文を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle(<1-2>, <1-2>);
        int i = 1;
        for (; i < <3-4>;) {
            亀.前に進む();
            亀.右を向く();
            i++;
        }
        亀.後に戻る();
    }
}`,
  },
  for5: {
    title: 'for文を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        int x = 0;
        for (int i = 2; i <= <4-5>; i++) {
            x += i;
        }
        x /= 3;
        Turtle 亀 = new Turtle(x + 1, 0);
        亀.前に進む();
    }
}`,
  },
  for6: {
    title: 'for文を使おう(6)',
    program: `public class Main {
    public static void main(String[] args) {
        int a = 0;
        int b = 100;
        for (int i = <4-5>; i > 0; i--) {
            a += i;
            b -= i;
        }
        a /= 4;
        b /= 5;
        Turtle 亀 = new Turtle(a % 6, b % 6);
        亀.前に進む();
    }
}`,
  },
  for7: {
    title: 'for文を使おう(7)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle(3, 3);
        int sum = 0;
        for (int i = 1; i <= <4-6>; i++) {
            sum += i;
            亀.前に進む();
            亀.左を向く();
        }
        for (int i = sum / 4; i >= 0; i--) {
            亀.前に進む();
            亀.前に進む();
            亀.右を向く();
        }
    }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner1L3Countdown',
    '残りの回数を減らす',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(1, 1);
        int remaining = ${variant};
        while (remaining > 0) {
            t.前に進む();
            remaining--;
        }
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L3RepeatedTurn',
    '同じ向きに回る',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(1, 1);
        for (int i = 0; i < ${variant}; i++) {
            t.右を向く();
        }
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L3RepeatedIncrement',
    '値を一ずつ増やす',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(1, 1);
        int value = 0;
        for (int i = 0; i < ${variant}; i++) {
            value++;
        }
    }
}
`
  ),

  challengeI3CountdownRetreat: {
    generation: generation.loops,
    title: '数えながら戻る',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        t.前に進む();
        t.前に進む();
        t.前に進む();
        for (int i = 2; i > 0; i--) {
            t.後に戻る();
        }
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI3StrideCounter: {
    generation: generation.loops,
    title: '二つずつ数える',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        for (int i = 0; i < 5; i += 2) {
            t.前に進む();
            t.右を向く();
        }
        t.後に戻る();
    }
}`,
  },
  challengeI3ConsumedBudget: {
    generation: generation.loops,
    title: '二つずつ使う残り',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(1, 1);
        int budget = 5;
        while (budget > 0) {
            t.前に進む();
            budget -= 2;
        }
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI3AccumulatedOrigin: {
    generation: generation.loops,
    title: '計算してから出発',
    program: `public class Main {
    public static void main(String[] args) {
        int sum = 0;
        for (int i = 1; i < 3; i++) {
            sum += i;
        }
        int y = sum - 2;
        Turtle t = new Turtle(sum, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI3MultiplicativeStop: {
    generation: generation.loops,
    title: '倍になるカウンター',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        int n = 1;
        while (n < 8) {
            t.前に進む();
            n *= 2;
        }
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI3ChainedLoops: {
    generation: generation.loops,
    title: '続けて使うカウンター',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        int n = 3;
        while (n > 1) {
            t.前に進む();
            n--;
        }
        t.右を向く();
        while (n < 3) {
            t.前に進む();
            n++;
        }
    }
}`,
  },
  challengeI3ShrinkingLimit: {
    generation: generation.loops,
    title: '近づく二つの値',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 1);
        int i = 0;
        int limit = 4;
        while (i < limit) {
            t.前に進む();
            i++;
            limit--;
        }
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI3PreupdatedBudget: {
    generation: generation.loops,
    title: '先に減らして進む',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(3, 3);
        int remaining = 2;
        while (remaining > 0) {
            remaining--;
            t.後に戻る();
            t.左を向く();
        }
        t.前に進む();
        t.右を向く();
    }
}`,
  },
  challengeI3RemainderOrigin: {
    generation: generation.loops,
    title: '合計の余りから出発',
    program: `public class Main {
    public static void main(String[] args) {
        int sum = 1;
        for (int i = 1; i <= 2; i++) {
            sum += i * 2;
        }
        int x = sum % 3;
        int y = sum / 3;
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI3ZeroPassSection: {
    generation: generation.loops,
    title: '実行されない区間',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        t.前に進む();
        for (int i = 3; i < 2; i++) {
            t.後に戻る();
        }
        t.右を向く();
        for (int j = 0; j < 2; j++) {
            t.前に進む();
        }
        t.左を向く();
    }
}`,
  },
} as const;
