import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustWhile1: {
    title: 'while文を使おう(1)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-7>, 0);
    let mut i = 0;
    while i < <3-6> {
        亀.前に進む();
        i += 1;
    }
}`,
  },
  rustWhile3: {
    title: 'while文を使おう(2)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-5>, <1-5>);
    let mut i = 0;
    while i < <2-4> {
        i += 1;
        亀.前に進む();
        亀.右を向く();
    }
}`,
  },
  rustWhile5: {
    title: 'while文を使おう(3)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-3>, 0);
    let mut i = 1;
    while i < <3-5> {
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.左を向く();
        i += 1;
    }
}`,
  },
  rustWhileCountdown: {
    title: 'while文を使おう(4)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-7>, 6);
    let mut n = <3-6>;
    while n > 0 {
        亀.後に戻る();
        n -= 1;
    }
    亀.右を向く();
}`,
  },
  rustFor1: {
    title: 'for文を使おう(1)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-7>, 0);
    for _ in 0..<3-6> {
        亀.前に進む();
    }
}`,
  },
  rustFor5: {
    title: 'for文を使おう(2)',
    program: `fn main() {
    let mut x = 0;
    for i in 2..=<4-6> {
        x += i;
    }
    x /= 3;
    let mut 亀 = Turtle::new(x + 1, <0-6>);
    亀.前に進む();
}`,
  },
  rustFor6: {
    title: 'for文を使おう(3)',
    program: `fn main() {
    let mut a = 0;
    let mut b = 100;
    for i in (1..=<3-6>).rev() {
        a += i;
        b -= i;
    }
    a /= 4;
    b /= 5;
    let mut 亀 = Turtle::new(a % 6, b % 6);
    亀.前に進む();
}`,
  },
  rustFor7: {
    title: 'for文を使おう(4)',
    program: `fn main() {
    let mut 亀 = Turtle::new(3, 3);
    let mut sum = 0;
    for i in 1..=<4-7> {
        sum += i;
        亀.前に進む();
        亀.左を向く();
    }
    for _ in 0..sum / 4 {
        亀.前に進む();
        亀.前に進む();
        亀.右を向く();
    }
}`,
  },
  rustChallengeI3StrideCounter: {
    title: 'とびとびに数える',
    program: `fn main() {
    let mut t = Turtle::new(<1-5>, <1-5>);
    for _ in (0..<3-7>).step_by(2) {
        t.前に進む();
        t.右を向く();
    }
    t.後に戻る();
}`,
    generation: generation.loops,
  },
  rustChallengeI3ConsumedBudget: {
    title: '残りがちょうどなくならない',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    let mut budget = <3-8>;
    while budget > 0 {
        t.前に進む();
        budget -= 2;
    }
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.loops,
  },
  rustChallengeI3MultiplicativeStop: {
    title: '倍になるカウンター',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, 1);
    let mut n = <1-4>;
    while n < 8 {
        t.前に進む();
        n *= 2;
    }
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.loops,
  },
  rustChallengeI3ChainedLoops: {
    title: '続けて使うカウンター',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, 1);
    let mut n = <3-6>;
    while n > 1 {
        t.前に進む();
        n -= 1;
    }
    t.右を向く();
    while n < 3 {
        t.前に進む();
        n += 1;
    }
}`,
    generation: generation.loops,
  },
  rustChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `fn main() {
    let mut t = Turtle::new(<1-7>, 1);
    let mut i = 0;
    let mut limit = <3-8>;
    while i < limit {
        t.前に進む();
        i += 1;
        limit -= 1;
    }
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.loops,
  },
  rustChallengeI3ZeroPassSection: {
    title: '実行されない区間',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <1-6>);
    t.前に進む();
    for _ in 3..2 {
        t.後に戻る();
    }
    t.右を向く();
    for _ in 0..<2-4> {
        t.前に進む();
    }
    t.左を向く();
}`,
    generation: generation.loops,
  },
  rustChallengeI3InclusiveRange: {
    title: '終わりの値を含む範囲',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-4>);
    let n = <1-4>;
    for _ in 0..n {
        t.前に進む();
    }
    t.右を向く();
    for _ in 1..=n {
        t.前に進む();
    }
    for _ in 1..n + 1 {
        t.後に戻る();
    }
}`,
    generation: generation.loops,
  },
} as const satisfies Record<string, Problem>;
