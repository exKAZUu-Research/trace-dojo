import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigWhile1: {
    title: 'while文を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, 0);
    var i: i32 = 0;
    while (i < <3-7>) {
        t.@"前に進む"();
        i += 1;
    }
}`,
  },
  zigWhile2: {
    title: 'while文を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<1-6>, <1-6>);
    var i: i32 = <0-2>;
    while (i < 3) : (i += 1) {
        t.@"前に進む"();
        t.@"右を向く"();
    }
}`,
  },
  zigWhile3: {
    title: 'while文を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-3>);
    t.@"右を向く"();
    var i: i32 = 0;
    while (i < <1-4>) {
        i += 1;
        t.@"前に進む"();
        t.@"前に進む"();
        t.@"左を向く"();
    }
}`,
  },
  zigWhile4: {
    title: 'while文を使おう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    var i: i32 = <2-4>;
    while (i > 0) : (i -= 1) {
        t.@"前に進む"();
        t.@"右を向く"();
        t.@"前に進む"();
        t.@"左を向く"();
    }
}`,
  },
  zigFor1: {
    title: 'for文を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, 0);
    for (0..<3-7>) |_| {
        t.@"前に進む"();
    }
}`,
  },
  zigFor2: {
    title: 'for文を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<1-5>, <1-5>);
    for (1..<2-5>) |_| {
        t.@"前に進む"();
        t.@"右を向く"();
    }
    t.@"後に戻る"();
}`,
  },
  zigFor3: {
    title: 'for文を使おう(3)',
    program: `pub fn main() void {
    var x: usize = 0;
    for (2..<4-7>) |i| {
        x += i;
    }
    x /= 3;
    const t = Turtle.init(x, <0-6>);
    t.@"前に進む"();
}`,
  },
  zigFor4: {
    title: 'for文を使おう(4)',
    program: `pub fn main() void {
    var a: usize = 0;
    var b: usize = <40-49>;
    for (1..<4-6>) |i| {
        a += i;
        b -= i;
    }
    a /= 4;
    b /= 5;
    const t = Turtle.init(a % 6, b % 6);
    t.@"前に進む"();
}`,
  },
  zigFor5: {
    title: 'for文を使おう(5)',
    program: `pub fn main() void {
    const t = Turtle.init(<2-5>, <2-5>);
    var sum: usize = 0;
    for (1..<4-7>) |i| {
        sum += i;
        t.@"前に進む"();
        t.@"左を向く"();
    }
    for (0..sum / 5) |_| {
        t.@"前に進む"();
        t.@"右を向く"();
    }
}`,
  },
  zigChallengeI3StrideCounter: {
    title: 'とびとびに数える',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-5>);
    var i: i32 = 0;
    while (i < <3-7>) : (i += 2) {
        t.@"前に進む"();
        t.@"右を向く"();
    }
    t.@"後に戻る"();
}`,
    generation: generation.loops,
  },
  zigChallengeI3ConsumedBudget: {
    title: 'まとめて使う残り',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, 0);
    var budget: i32 = <3-8>;
    while (budget > 0) {
        t.@"前に進む"();
        budget -= 2;
    }
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.loops,
  },
  zigChallengeI3MultiplicativeStop: {
    title: '掛け算で増えるカウンター',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, 0);
    var n: i32 = <1-4>;
    while (n < 8) {
        t.@"前に進む"();
        n *= 2;
    }
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.loops,
  },
  zigChallengeI3ChainedLoops: {
    title: '続けて使うカウンター',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, 0);
    var n: i32 = <2-6>;
    while (n > 1) {
        t.@"前に進む"();
        n -= 1;
    }
    t.@"右を向く"();
    while (n < 3) {
        t.@"前に進む"();
        n += 1;
    }
}`,
    generation: generation.loops,
  },
  zigChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `pub fn main() void {
    const t = Turtle.init(<1-7>, 0);
    var i: i32 = 0;
    var limit: i32 = <3-9>;
    while (i < limit) {
        t.@"前に進む"();
        i += 1;
        limit -= 1;
    }
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.loops,
  },
  zigChallengeI3PreupdatedBudget: {
    title: '先に減らしてから使う',
    program: `pub fn main() void {
    const t = Turtle.init(<2-5>, <2-5>);
    var remaining: i32 = <1-4>;
    while (remaining > 0) {
        remaining -= 1;
        t.@"後に戻る"();
        t.@"左を向く"();
    }
    t.@"前に進む"();
    t.@"右を向く"();
}`,
    generation: generation.loops,
  },
  zigChallengeI3ZeroPassSection: {
    title: '繰り返しの始まりと終わり',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-5>);
    t.@"前に進む"();
    for (3..3) |_| {
        t.@"後に戻る"();
    }
    t.@"右を向く"();
    for (0..2) |_| {
        t.@"前に進む"();
    }
    t.@"左を向く"();
}`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
