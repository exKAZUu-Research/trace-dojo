import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigArray1: {
    title: '配列を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    const steps = [_]i32{ 2, <1-3>, <1-3> };
    for (0..steps.len) |i| {
        walk(t, steps[i]);
        t.@"右を向く"();
    }
}

fn walk(t: Turtle, n: i32) void {
    var i: i32 = 0;
    while (i < n) : (i += 1) {
        t.@"前に進む"();
    }
}`,
  },
  zigArray2: {
    title: '配列を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    const commands = [_]u32{ 0, 1, 0, 2, 0 };
    for (commands) |c| {
        switch (c) {
            0 => t.@"前に進む"(),
            1 => t.@"右を向く"(),
            else => t.@"左を向く"(),
        }
    }
}`,
  },
  zigArray3: {
    title: '配列を使おう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-2>);
    const commands = [_]u32{ 0, 1, 0, 3, 2, 0 };
    var steps: u32 = <1-3>;
    for (commands) |c| {
        switch (c) {
            0 => {
                var k: u32 = 0;
                while (k < steps) : (k += 1) {
                    t.@"前に進む"();
                }
            },
            1 => t.@"右を向く"(),
            2 => t.@"左を向く"(),
            else => steps += 1,
        }
    }
}`,
  },
  zigArray4: {
    title: '配列を使おう(4)',
    program: `pub fn main() void {
    var sizes = [_]i32{ <1-3>, 0, <1-3> };
    sizes[1] = sizes[0] + sizes[2];
    const t = Turtle.init(sizes[1], sizes[0]);
    for (sizes) |n| {
        if (n >= 2) {
            t.@"前に進む"();
        }
    }
}`,
  },
  zigArray5: {
    title: '配列を使おう(5)',
    program: `pub fn main() void {
    const moves = [_]i32{ <1-3>, 1, <1-3> };
    const t = Turtle.init(total(moves[1..]), total(moves[0..2]));
    t.@"前に進む"();
}

fn total(xs: []const i32) i32 {
    var sum: i32 = 0;
    for (xs) |x| {
        sum += x;
    }
    return sum;
}`,
  },
  zigString1: {
    title: '文字列を使おう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, <0-5>);
    const route: []const u8 = "frflf";
    for (0..route.len) |i| {
        switch (route[i]) {
            'f' => t.@"前に進む"(),
            'r' => t.@"右を向く"(),
            else => t.@"左を向く"(),
        }
    }
}`,
  },
  zigString2: {
    title: '文字列を使おう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    const commands = [_][]const u8{ "ri", "aa", "fo" };
    for (commands) |command| {
        t.@"前に進む"();
        if (command[0] == 'f') {
            t.@"前に進む"();
        } else if (command[0] == 'r') {
            t.@"右を向く"();
        }
    }
}`,
  },
  zigString3: {
    title: '文字列を使おう(3)',
    program: `pub fn main() void {
    const word: []const u8 = "turtle";
    const t = Turtle.init(<0-4>, word.len - <4-7>);
    t.@"右を向く"();
    var i: usize = <1-3>;
    while (i < word.len) : (i += 2) {
        t.@"前に進む"();
    }
}`,
  },
  zigString4: {
    title: '文字列を使おう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-3>);
    const commands = [_][]const u8{ "ri", "add", "fo", "add", "le", "fo" };
    var n: i32 = <0-2>;
    for (commands) |command| {
        if (command.len == 3) {
            n += 1;
        } else if (command[0] == 'f') {
            walk(t, n);
        } else if (command[0] == 'r') {
            t.@"右を向く"();
        } else {
            t.@"左を向く"();
        }
    }
}

fn walk(t: Turtle, n: i32) void {
    var i: i32 = 0;
    while (i < n) : (i += 1) {
        t.@"前に進む"();
    }
}`,
  },
  zigChallengeI8ReverseArray: {
    title: '後ろから読む配列',
    program: `pub fn main() void {
    const values = [_]i32{ 1, <3-5>, <1-3> };
    var x: i32 = 0;
    var i: usize = values.len - 1;
    while (i >= 1) : (i -= 1) {
        x = values[i] - x;
    }
    const t = Turtle.init(x + 2, <1-4>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeI8MutateBeforeRead: {
    title: '書き換えてから読む',
    program: `pub fn main() void {
    var values = [_]i32{ <4-6>, <1-3> };
    values[0] = values[1] + 1;
    var total: i32 = 0;
    for (values) |v| {
        total += v;
    }
    const t = Turtle.init(total, <1-4>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeI8AdjacentComparison: {
    title: '隣の値を比べる',
    program: `pub fn main() void {
    const t = Turtle.init(<1-5>, <1-4>);
    const values = [_]i32{ 1, 3, 2 };
    var i: usize = 0;
    while (i + 1 < values.len) : (i += 1) {
        if (values[i] < values[i + 1]) {
            t.@"右を向く"();
        }
        t.@"前に進む"();
    }
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeI8FirstMatch: {
    title: '最初の一致を探す',
    program: `pub fn main() void {
    const values = [_]i32{ 2, 4, 3, 5, 4 };
    const target: i32 = <3-6>;
    var found: usize = 0;
    for (values, 0..) |v, i| {
        if (v == target) {
            found = i;
            break;
        }
    }
    const t = Turtle.init(found, <1-4>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeI8CopiedElement: {
    title: '要素のコピー',
    program: `pub fn main() void {
    const values = [_]i32{ <1-4>, 3 };
    var copied = values[0];
    copied += 1;
    const t = Turtle.init(values[0], copied);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"後に戻る"();
}`,
    generation: generation.arrays,
  },
  zigChallengeI8CharacterCount: {
    title: '文字を数える',
    program: `pub fn main() void {
    const text: []const u8 = "aba";
    var count: i32 = 0;
    for (0..text.len) |i| {
        if (text[i] == 'a') {
            count += 1;
        }
    }
    const t = Turtle.init(count, <1-4>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeI8ReverseCharacters: {
    title: '文字列を逆に読む',
    program: `pub fn main() void {
    const t = Turtle.init(<2-6>, <1-5>);
    const text: []const u8 = "oxo";
    var i: usize = text.len;
    while (i > 0) {
        i -= 1;
        if (text[i] == 'x') {
            t.@"左を向く"();
        } else {
            t.@"前に進む"();
        }
    }
    t.@"後に戻る"();
}`,
    generation: generation.arrays,
  },
  zigChallengeI8WordLengths: {
    title: '単語の長さの合計',
    program: `pub fn main() void {
    const words = [_][]const u8{ "go", "up" };
    var total: usize = 0;
    for (words) |word| {
        total += word.len;
    }
    const t = Turtle.init(total, <1-4>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeI8DelimiterStop: {
    title: '区切りで止める',
    program: `pub fn main() void {
    const text: []const u8 = "ab|c";
    var count: usize = 0;
    for (0..text.len) |i| {
        if (text[i] == '|') {
            break;
        }
        count += 1;
    }
    const t = Turtle.init(count, <1-4>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
