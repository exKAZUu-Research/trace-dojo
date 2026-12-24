import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigBreak1: {
    title: 'break文を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, <0-5>);
    while (true) {
        if (!t.@"前に進めるか"()) break;
        t.@"前に進む"();
    }
}`,
  },
  zigBreak2: {
    title: 'break文を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<2-5>, <2-5>);
    while (true) {
        if (!t.@"前に進めるか"()) break;
        t.@"前に進む"();
        t.@"右を向く"();
        if (!t.@"前に進めるか"()) break;
        t.@"前に進む"();
        t.@"左を向く"();
    }
}`,
  },
  zigBreak3: {
    title: 'break文を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<2-5>, <2-5>);
    for (0..3) |_| {
        while (true) {
            if (!t.@"前に進めるか"()) break;
            t.@"前に進む"();
        }
        t.@"左を向く"();
    }
}`,
  },
  zigBreak4: {
    title: 'break文を使おう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<1-4>, <1-4>);
    outer: for (0..4) |i| {
        for (0..3) |j| {
            if (i + j == <3-5>) break :outer;
            t.@"前に進む"();
        }
        t.@"右を向く"();
    }
    t.@"後に戻る"();
}`,
  },
  zigBreak5: {
    title: 'break文を使おう(5)',
    program: `pub fn main() void {
    const t = Turtle.init(<3-6>, <3-6>);
    for (0..3) |_| {
        for (0..6) |j| {
            if (!t.@"前に進めるか"()) break;
            t.@"前に進む"();
            if (j % 3 == 0) {
                t.@"左を向く"();
            } else {
                t.@"右を向く"();
            }
        }
        t.@"右を向く"();
    }
}`,
  },
  zigContinue1: {
    title: 'continue文を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, <0-3>);
    for (0..<3-6>) |i| {
        if (i == 0) continue;
        t.@"前に進む"();
    }
}`,
  },
  zigContinue2: {
    title: 'continue文を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <1-4>);
    for (0..<5-8>) |i| {
        if (i % <2-4> == 1) {
            t.@"右を向く"();
            continue;
        }
        t.@"前に進む"();
    }
}`,
  },
  zigContinue3: {
    title: 'continue文を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    for (0..2) |i| {
        for (i * 4..8) |j| {
            if (j % 4 == 1) {
                t.@"右を向く"();
                continue;
            } else if (j % 4 == 3) {
                t.@"左を向く"();
                continue;
            }
            t.@"前に進む"();
        }
        t.@"左を向く"();
    }
}`,
  },
  zigContinue4: {
    title: 'continue文を使おう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, <0-7>);
    for (0..3) |i| {
        for (i..6) |j| {
            if (j % 2 == 0) {
                t.@"右を向く"();
                continue;
            }
            if (t.@"前に進めるか"()) {
                t.@"前に進む"();
            }
        }
        t.@"左を向く"();
    }
}`,
  },
  zigContinue5: {
    title: 'continue文を使おう(5)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, <0-2>);
    var i: i32 = 0;
    while (i < <4-7>) : (i += 1) {
        if (i == 1) continue;
        t.@"前に進む"();
    }
}`,
  },
  zigChallengeI6ThresholdBreak: {
    title: '合計が届いたら終了',
    program: `pub fn main() void {
    var sum: usize = 0;
    for (1..5) |i| {
        sum += i;
        if (sum >= 3) break;
    }
    const t = Turtle.init(sum, <0-6>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.jumps,
  },
  zigChallengeI6BreakBeforeAction: {
    title: '動く前の break',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, <0-4>);
    for (0..4) |i| {
        if (i == 2) break;
        t.@"前に進む"();
    }
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
}`,
    generation: generation.jumps,
  },
  zigChallengeI6InnerBreak: {
    title: '内側だけを抜ける',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-4>);
    for (0..2) |i| {
        for (0..3) |j| {
            t.@"前に進む"();
            if (j == i) break;
        }
        t.@"右を向く"();
    }
}`,
    generation: generation.jumps,
  },
  zigChallengeI6SkippedSum: {
    title: '加えない回',
    program: `pub fn main() void {
    var sum: usize = 0;
    for (1..4) |i| {
        if (i == 2) continue;
        sum += i;
    }
    const t = Turtle.init(sum, <0-6>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.jumps,
  },
  zigChallengeI6ProgressBeforeContinue: {
    title: '先に減らして次へ',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, <0-4>);
    var remaining: i32 = 3;
    while (remaining > 0) {
        remaining -= 1;
        if (remaining == 1) continue;
        t.@"前に進む"();
    }
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.jumps,
  },
  zigChallengeI6SkipThenStop: {
    title: '飛ばしてから止める',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, <0-4>);
    for (0..5) |i| {
        if (i == 1) continue;
        if (i == 3) break;
        t.@"前に進む"();
    }
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.jumps,
  },
  zigChallengeI6GuardedExit: {
    title: '進めるかを確かめて抜ける',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, 4);
    for (0..4) |_| {
        if (!t.@"前に進めるか"()) {
            t.@"右を向く"();
            break;
        }
        t.@"前に進む"();
    }
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.jumps,
  },
  zigChallengeI6OuterContinue: {
    title: '外側の次の回へ',
    program: `pub fn main() void {
    const t = Turtle.init(<2-6>, <2-6>);
    outer: for (0..3) |i| {
        t.@"右を向く"();
        for (0..3) |j| {
            if (j > i) continue :outer;
            t.@"前に進む"();
        }
        t.@"左を向く"();
    }
}`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
