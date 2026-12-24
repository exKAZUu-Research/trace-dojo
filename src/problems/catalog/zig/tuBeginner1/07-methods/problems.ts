import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigFunction1: {
    title: '関数を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-5>);
    walkTwo(t);
    t.@"右を向く"();
    walkThree(t);
}

fn walkTwo(t: Turtle) void {
    t.@"前に進む"();
    t.@"前に進む"();
}

fn walkThree(t: Turtle) void {
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"前に進む"();
}`,
  },
  zigFunction2: {
    title: '関数を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-3>);
    walk(t, <2-4>);
    t.@"右を向く"();
    walk(t, <1-3>);
}

fn walk(t: Turtle, n: usize) void {
    for (0..n) |_| {
        t.@"前に進む"();
    }
}`,
  },
  zigFunction3: {
    title: '関数を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-5>);
    walkTwo(t);
    t.@"右を向く"();
    walkFour(t);
}

fn walkTwo(t: Turtle) void {
    t.@"前に進む"();
    t.@"前に進む"();
}

fn walkFour(t: Turtle) void {
    walkTwo(t);
    walkTwo(t);
}`,
  },
  zigFunction4: {
    title: '関数を使おう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <1-4>);
    drawHook(t);
    t.@"後に戻る"();
    t.@"後に戻る"();
    drawHook(t);
}

fn drawHook(t: Turtle) void {
    for (0..<2-4>) |_| {
        t.@"前に進む"();
        t.@"右を向く"();
    }
}`,
  },
  zigReturn1: {
    title: 'return文を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, 0);
    const x = double(<1-4>);
    walk(t, x);
}

fn walk(t: Turtle, n: usize) void {
    for (0..n) |_| {
        t.@"前に進む"();
    }
}

fn double(a: usize) usize {
    return a * 2;
}`,
  },
  zigReturn2: {
    title: 'return文を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(0, <0-3>);
    var x = double(<1-3>);
    walk(t, x);
    t.@"右を向く"();
    x = double(x - 1);
    walk(t, x);
}

fn walk(t: Turtle, n: usize) void {
    for (0..n) |_| {
        t.@"前に進む"();
    }
}

fn double(a: usize) usize {
    return a * 2;
}`,
  },
  zigReturn3: {
    title: 'return文を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, 0);
    walk(t, add(1, <0-3>));
    walk(t, add(1, <1-3>));
}

fn walk(t: Turtle, n: usize) void {
    for (0..n) |_| {
        t.@"前に進む"();
    }
}

fn add(a: usize, b: usize) usize {
    return a + b;
}`,
  },
  zigReturn4: {
    title: 'return文を使おう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    for (0..<3-5>) |i| {
        if (isEven(i)) {
            t.@"右を向く"();
            walkTwo(t);
        } else {
            walkTwo(t);
            t.@"右を向く"();
            t.@"右を向く"();
        }
    }
}

fn walkTwo(t: Turtle) void {
    t.@"前に進む"();
    t.@"前に進む"();
}

fn isEven(a: usize) bool {
    return a % 2 == 0;
}`,
  },
  zigChallengeI7ValueSnapshot: {
    title: '引数に渡した値',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, <0-2>);
    const n: usize = 1;
    advance(t, n);
    for (0..n) |_| {
        t.@"前に進む"();
    }
    t.@"右を向く"();
    t.@"前に進む"();
}

fn advance(t: Turtle, n: usize) void {
    var m = n;
    m += 1;
    for (0..m) |_| {
        t.@"前に進む"();
    }
}`,
    generation: generation.methods,
  },
  zigChallengeI7ObjectMutation: {
    title: '関数に渡した亀',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    corner(t);
    t.@"前に進む"();
    corner(t);
    t.@"後に戻る"();
}

fn corner(t: Turtle) void {
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"後に戻る"();
}`,
    generation: generation.methods,
  },
  zigChallengeI7ReturnedBudget: {
    title: '返された残り',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-6>);
    const remaining = consume(t, <2-5>);
    t.@"右を向く"();
    for (0..remaining) |_| {
        t.@"前に進む"();
    }
}

fn consume(t: Turtle, budget: usize) usize {
    t.@"前に進む"();
    return budget - 1;
}`,
    generation: generation.methods,
  },
  zigChallengeI7EarlyReturnGuard: {
    title: 'すぐ戻る呼び出し',
    program: `pub fn main() void {
    const t = Turtle.init(<1-5>, <0-4>);
    guarded(t, 0);
    t.@"右を向く"();
    guarded(t, 1);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}

fn guarded(t: Turtle, enabled: i32) void {
    if (enabled == 0) {
        return;
    }
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.methods,
  },
  zigChallengeI7ArgumentOrder: {
    title: '二つの引数の順番',
    program: `pub fn main() void {
    const x = difference(<4-7>, 2);
    const y = difference(x, <1-3>);
    const t = Turtle.init(x, y);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}

fn difference(left: i32, right: i32) i32 {
    const result = left - right;
    return result;
}`,
    generation: generation.methods,
  },
  zigChallengeI7NestedComposition: {
    title: '戻り値を次の呼び出しへ',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-2>);
    travel(t, <2-5>);
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}

fn travel(t: Turtle, request: usize) void {
    const count = reduce(request);
    for (0..count) |_| {
        t.@"前に進む"();
    }
}

fn reduce(n: usize) usize {
    return n - 1;
}`,
    generation: generation.methods,
  },
  zigChallengeI7LocalShadow: {
    title: '同じ名前の別の変数',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-4>);
    const count: usize = 1;
    localWalk(t);
    t.@"右を向く"();
    for (0..count) |_| {
        t.@"前に進む"();
    }
}

fn localWalk(t: Turtle) void {
    var count: usize = 2;
    for (0..count) |_| {
        t.@"前に進む"();
    }
    count = 0;
}`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
