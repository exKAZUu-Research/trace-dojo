import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigDoubleLoop1: {
    title: '二重ループ(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    for (0..<2-4>) |_| {
        for (0..<2-4>) |_| {
            t.@"前に進む"();
        }
        t.@"右を向く"();
    }
}`,
  },
  zigDoubleLoop2: {
    title: '二重ループ(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    const n: usize = <3-5>;
    for (0..n) |i| {
        for (0..n - i) |_| {
            t.@"前に進む"();
        }
        t.@"右を向く"();
    }
}`,
  },
  zigDoubleLoop3: {
    title: '二重ループ(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <2-5>);
    for (1..<3-5>) |i| {
        var j: usize = i;
        while (j > 0) : (j -= 1) {
            t.@"前に進む"();
        }
        t.@"右を向く"();
    }
}`,
  },
  zigDoubleLoop4: {
    title: '二重ループ(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, 0);
    for (0..3) |i| {
        for (<0-2>..i + 1) |_| {
            t.@"前に進む"();
        }
        t.@"右を向く"();
        for (0..i) |_| {
            t.@"前に進む"();
        }
        t.@"左を向く"();
    }
}`,
  },
  zigIf1: {
    title: 'if文を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    for (0..<6-9>) |i| {
        t.@"前に進む"();
        if (i % 3 == 2) {
            t.@"右を向く"();
        }
    }
}`,
  },
  zigIf2: {
    title: 'if文を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    for (0..<3-6>) |i| {
        t.@"前に進む"();
        if (i % 2 == 0) {
            t.@"右を向く"();
        } else {
            t.@"左を向く"();
        }
    }
}`,
  },
  zigIf3: {
    title: 'if文を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-5>);
    for (0..2) |_| {
        for (0..<2-4>) |j| {
            if (j % 2 == 0) {
                t.@"前に進む"();
            } else {
                t.@"右を向く"();
            }
        }
        t.@"前に進む"();
        t.@"左を向く"();
    }
}`,
  },
  zigChallengeI4EmptyInnerPass: {
    title: '外側の番号で決まる内側の回数',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <2-6>);
    for (0..<2-4>) |i| {
        for (0..i) |_| {
            t.@"前に進む"();
        }
        t.@"右を向く"();
    }
    t.@"後に戻る"();
}`,
    generation: generation.branches,
  },
  zigChallengeI4GridAccumulator: {
    title: '二重ループの合計',
    program: `pub fn main() void {
    var sum: usize = 0;
    for (0..2) |i| {
        for (0..<1-3>) |j| {
            sum += i + j;
        }
    }
    const t = Turtle.init(sum, <0-6>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.branches,
  },
  zigChallengeI4UpdatedCondition: {
    title: '更新してから判定',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <1-5>);
    var n: i32 = 0;
    for (0..<3-5>) |_| {
        n += 1;
        if (n < 2) {
            t.@"右を向く"();
        } else {
            t.@"前に進む"();
        }
    }
}`,
    generation: generation.branches,
  },
  zigChallengeI4IndependentConditions: {
    title: '二つの判定',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-5>);
    var state: i32 = 0;
    for (0..<2-4>) |_| {
        if (state == 0) {
            state = 1;
            t.@"右を向く"();
        }
        if (state == 1) {
            t.@"前に進む"();
        }
    }
}`,
    generation: generation.branches,
  },
  zigChallengeI4NestedConditions: {
    title: '内側まで進む判定',
    program: `pub fn main() void {
    const t = Turtle.init(<0-2>, <0-6>);
    for (0..<3-5>) |i| {
        if (i > 0) {
            if (i == 1) {
                t.@"右を向く"();
            } else {
                t.@"前に進む"();
            }
        }
        t.@"前に進む"();
    }
}`,
    generation: generation.branches,
  },
  zigChallengeI4BranchAssignment: {
    title: '分岐で変わる値',
    program: `pub fn main() void {
    var x: i32 = <0-3>;
    for (0..2) |i| {
        if (i == 0) {
            x += 2;
        } else {
            x -= 1;
        }
    }
    const t = Turtle.init(x, <0-6>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.branches,
  },
  zigChallengeI4LaggedState: {
    title: '一つ前の値で判定',
    program: `pub fn main() void {
    const t = Turtle.init(<1-5>, <1-5>);
    var previous: usize = 0;
    for (1..<4-6>) |i| {
        if (previous == 1) {
            t.@"右を向く"();
        } else {
            t.@"前に進む"();
        }
        previous = i;
    }
}`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
