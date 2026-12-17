import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigElseIf1: {
    title: 'else if文を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, 1);
    for (0..<4-7>) |i| {
        if (i < 2) {
            t.@"前に進む"();
        } else if (i == 2) {
            t.@"左を向く"();
        } else {
            t.@"後に戻る"();
        }
    }
}`,
  },
  zigElseIf2: {
    title: 'else if文を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-3>);
    for (0..<5-8>) |i| {
        if (i % 4 == 0) {
            t.@"前に進む"();
        } else if (i % 4 == 1) {
            t.@"右を向く"();
        } else if (i % 4 == 2) {
            t.@"前に進む"();
        } else {
            t.@"左を向く"();
        }
    }
}`,
  },
  zigElseIf3: {
    title: 'else if文を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, 2);
    for (0..7) |i| {
        if (i < 2) {
            t.@"前に進む"();
        } else if (i == 2) {
            t.@"左を向く"();
        } else if (i == <4-6>) {
            t.@"右を向く"();
        } else {
            t.@"後に戻る"();
        }
    }
}`,
  },
  zigElseIf4: {
    title: 'else if文を使おう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    for (0..<7-9>) |i| {
        if (i % 5 == 1) {
            t.@"右を向く"();
        } else if (i % 5 == 3) {
            t.@"左を向く"();
        } else {
            t.@"前に進む"();
        }
    }
}`,
  },
  zigSwitch1: {
    title: 'switch文を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, 2);
    for (0..<4-7>) |i| {
        switch (i) {
            0, 1 => t.@"前に進む"(),
            2 => t.@"左を向く"(),
            else => t.@"後に戻る"(),
        }
    }
}`,
  },
  zigSwitch2: {
    title: 'switch文を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-3>);
    for (0..<5-8>) |i| {
        switch (i % 4) {
            1 => t.@"右を向く"(),
            3 => t.@"左を向く"(),
            else => t.@"前に進む"(),
        }
    }
}`,
  },
  zigSwitch3: {
    title: 'switch文を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<1-5>, <0-3>);
    for (0..<6-8>) |i| {
        switch (i) {
            0...1 => t.@"前に進む"(),
            2 => t.@"左を向く"(),
            4...5 => t.@"右を向く"(),
            else => t.@"後に戻る"(),
        }
    }
}`,
  },
  zigSwitch4: {
    title: 'switch文を使おう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, <3-7>);
    for (0..<8-11>) |i| {
        switch (i % 6) {
            0 => t.@"左を向く"(),
            1, 2 => {
                t.@"後に戻る"();
                t.@"右を向く"();
            },
            3 => t.@"右を向く"(),
            else => t.@"前に進む"(),
        }
    }
}`,
  },
  zigChallengeI5OverlappingRanges: {
    title: '重なる条件',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-4>);
    for (1..4) |n| {
        if (n < 3) {
            t.@"前に進む"();
        } else if (n < 4) {
            t.@"右を向く"();
        } else {
            t.@"後に戻る"();
        }
    }
    t.@"前に進む"();
}`,
    generation: generation.selection,
  },
  zigChallengeI5DescendingCategories: {
    title: '減りながら分岐',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    var n: i32 = 3;
    while (n > 0) : (n -= 1) {
        if (n > 2) {
            t.@"前に進む"();
            t.@"右を向く"();
        } else if (n == 2) {
            t.@"前に進む"();
        } else {
            t.@"左を向く"();
            t.@"前に進む"();
        }
    }
}`,
    generation: generation.selection,
  },
  zigChallengeI5ComputedSelector: {
    title: '計算した番号で選ぶ',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-5>);
    var total: usize = 0;
    for (1..4) |i| {
        total += i;
        switch (total % 3) {
            0 => t.@"前に進む"(),
            else => t.@"右を向く"(),
        }
    }
}`,
    generation: generation.selection,
  },
  zigChallengeI5GroupedState: {
    title: 'まとめられた番号',
    program: `pub fn main() void {
    var x: i32 = <0-3>;
    for (1..4) |n| {
        switch (n) {
            1, 3 => x += 1,
            else => x += 2,
        }
    }
    const t = Turtle.init(x, <1-6>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.selection,
  },
  zigChallengeI5DefaultTransition: {
    title: '既定から次の状態へ',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-5>);
    var state: i32 = 4;
    for (0..2) |_| {
        switch (state) {
            1 => t.@"前に進む"(),
            else => {
                state = 1;
                t.@"右を向く"();
            },
        }
    }
    t.@"前に進む"();
}`,
    generation: generation.selection,
  },
  zigChallengeI5NestedSelection: {
    title: 'ケースの中の判定',
    program: `pub fn main() void {
    const t = Turtle.init(<1-4>, <0-3>);
    for (0..3) |i| {
        switch (i % 2) {
            0 => {
                if (i == 0) {
                    t.@"右を向く"();
                } else {
                    t.@"左を向く"();
                }
            },
            else => t.@"前に進む"(),
        }
        t.@"前に進む"();
    }
}`,
    generation: generation.selection,
  },
  zigChallengeI5StateCycle: {
    title: '巡る状態',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, <0-5>);
    var state: i32 = 0;
    for (0..3) |_| {
        switch (state) {
            0 => {
                t.@"前に進む"();
                state = 2;
            },
            2 => {
                t.@"右を向く"();
                state = 1;
            },
            else => {
                t.@"前に進む"();
                state = 0;
            },
        }
    }
}`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
