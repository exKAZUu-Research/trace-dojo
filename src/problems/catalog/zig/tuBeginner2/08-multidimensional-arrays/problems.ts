import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigTwoDimensional1: {
    title: '二次元配列(1)',
    program: `pub fn main() void {
    // 各行は { 命令の種類, 回数 }。
    const commands = [5][2]u32{
        .{ 0, <2-4> },
        .{ 1, 1 },
        .{ 0, <1-3> },
        .{ 2, <1-3> },
        .{ 0, 1 },
    };
    const t = Turtle.init(<0-3>, 0);
    for (commands) |command| {
        const count = command[1];
        switch (command[0]) {
            0 => {
                var i: u32 = 0;
                while (i < count) : (i += 1) t.@"前に進む"();
            },
            1 => {
                var i: u32 = 0;
                while (i < count) : (i += 1) t.@"右を向く"();
            },
            else => {
                var i: u32 = 0;
                while (i < count) : (i += 1) t.@"左を向く"();
            },
        }
    }
}`,
  },
  zigTwoDimensional2: {
    title: '二次元配列(2)',
    program: `const forward: u32 = 0;
const turn_right: u32 = 1;
const turn_left: u32 = 2;

fn move(t: Turtle, command: [2]u32) void {
    switch (command[0]) {
        forward => {
            var i: u32 = 0;
            while (i < command[1]) : (i += 1) t.@"前に進む"();
        },
        turn_right => t.@"右を向く"(),
        turn_left => t.@"左を向く"(),
        else => {},
    }
}

pub fn main() void {
    const commands = [5][2]u32{
        .{ forward, <2-4> },
        .{ turn_right, 0 },
        .{ forward, <1-3> },
        .{ turn_left, 0 },
        .{ forward, 1 },
    };
    const t = Turtle.init(<0-3>, <0-2>);
    for (commands) |command| {
        move(t, command);
    }
}`,
  },
  zigTwoDimensional3: {
    title: '二次元配列(3)',
    program: `const forward: u32 = 0;
const turn_right: u32 = 1;
const put_turtle: u32 = 3;

pub fn main() void {
    // 亀を置く行だけが、三つ目の列まで使う。
    const commands = [6][3]u32{
        .{ put_turtle, <0-3>, <0-2> },
        .{ turn_right, 0, 0 },
        .{ forward, <2-4>, 0 },
        .{ put_turtle, 6, <3-5> },
        .{ forward, <1-3>, 0 },
        .{ turn_right, 0, 0 },
    };
    var t = Turtle.init(commands[0][1], commands[0][2]);
    var i: usize = 1;
    while (i < commands.len) : (i += 1) {
        const command = commands[i];
        switch (command[0]) {
            // 置き直すと、どこからも届かなくなった前の亀は消える。
            put_turtle => t = Turtle.init(command[1], command[2]),
            forward => {
                var j: u32 = 0;
                while (j < command[1]) : (j += 1) t.@"前に進む"();
            },
            turn_right => t.@"右を向く"(),
            else => {},
        }
    }
}`,
  },
  zigTwoDimensional4: {
    title: '二次元配列(4)',
    program: `const forward: u32 = 0;
const turn_right: u32 = 1;
const turn_left: u32 = 2;

pub fn main() void {
    // 一つの行が、一匹の亀の命令の列になる。
    const commands = [3][4]u32{
        .{ forward, forward, forward, forward },
        .{ forward, turn_right, forward, forward },
        .{ turn_left, forward, turn_right, forward },
    };
    var turtles: [3]Turtle = undefined;
    for (0..3) |n| {
        turtles[n] = Turtle.init(<1-3> + n * 2, <0-3>);
    }
    for (commands, 0..) |row, n| {
        for (row) |command| {
            switch (command) {
                forward => turtles[n].@"前に進む"(),
                turn_right => turtles[n].@"右を向く"(),
                turn_left => turtles[n].@"左を向く"(),
                else => {},
            }
        }
    }
}`,
  },
  zigThreeDimensional1: {
    title: '三次元配列(1)',
    program: `pub fn main() void {
    const cube = [2][2][3]u32{
        .{ .{ <1-4>, 0, 2 }, .{ 1, 1, 0 } },
        .{ .{ 2, 0, <1-4> }, .{ 2, 1, 1 } },
    };
    // 添字を三つ並べて、一つの値を選ぶ。
    const t = Turtle.init(cube[0][0][0], cube[1][0][2]);
    var i: u32 = 0;
    while (i < cube[1][1][0]) : (i += 1) {
        t.@"前に進む"();
    }
    t.@"右を向く"();
    var j: u32 = 0;
    while (j < cube[0][1][2] + cube[0][0][2]) : (j += 1) {
        t.@"前に進む"();
    }
}`,
  },
  zigThreeDimensional2: {
    title: '三次元配列(2)',
    program: `pub fn main() void {
    // 各亀の行は、一つ目が { x, y }、残りが { 命令の種類, 回数 }。
    const plans = [2][3][2]u32{
        .{ .{ <0-3>, 0 }, .{ 0, <2-4> }, .{ 1, 1 } },
        .{ .{ <4-7>, <3-5> }, .{ 2, 2 }, .{ 0, <1-3> } },
    };
    var turtles: [2]Turtle = undefined;
    for (plans, 0..) |plan, n| {
        turtles[n] = Turtle.init(plan[0][0], plan[0][1]);
        var j: usize = 1;
        while (j < plan.len) : (j += 1) {
            const count = plan[j][1];
            switch (plan[j][0]) {
                0 => {
                    var k: u32 = 0;
                    while (k < count) : (k += 1) turtles[n].@"前に進む"();
                },
                1 => {
                    var k: u32 = 0;
                    while (k < count) : (k += 1) turtles[n].@"右を向く"();
                },
                else => {
                    var k: u32 = 0;
                    while (k < count) : (k += 1) turtles[n].@"左を向く"();
                },
            }
        }
    }
}`,
  },
  zigThreeDimensional3: {
    title: '三次元配列(3)',
    program: `pub fn main() void {
    const layers = [2][2][2]u32{
        .{ .{ 0, 1 }, .{ <0-3>, 0 } },
        .{ .{ 0, 1 }, .{ 0, <0-2> } },
    };
    var total: u32 = 0;
    for (layers) |layer| {
        for (layer) |row| {
            for (row) |value| {
                total += value;
            }
        }
    }
    const t = Turtle.init(total, <0-3>);
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"右を向く"();
}`,
  },
  zigChallengeII8SelectedRowSum: {
    title: '選んだ行の合計',
    program: `pub fn main() void {
    const grid = [3][3]u32{
        .{ 1, <0-2>, 1 },
        .{ 2, 0, <0-2> },
        .{ 0, 1, 1 },
    };
    var sum: u32 = 0;
    for (grid[1]) |value| {
        sum += value;
    }
    const t = Turtle.init(sum, <0-3>);
    t.@"前に進む"();
    t.@"前に進む"();
}`,
    generation: generation.exceptions,
  },
  zigChallengeII8ColumnSum: {
    title: '列をたどる合計',
    program: `pub fn main() void {
    const grid = [3][2]u32{
        .{ <0-2>, 2 },
        .{ 1, 0 },
        .{ <1-3>, 1 },
    };
    var sum: u32 = 0;
    for (grid) |row| {
        sum += row[0];
    }
    const t = Turtle.init(<0-3>, sum);
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
}`,
    generation: generation.exceptions,
  },
  zigChallengeII8DiagonalComparison: {
    title: '対角の値を比べる',
    program: `pub fn main() void {
    const grid = [3][3]i32{
        .{ <3-6>, 0, 1 },
        .{ 2, 1, 0 },
        .{ 0, 4, <0-3> },
    };
    const t = Turtle.init(<2-7>, <0-3>);
    if (grid[0][0] > grid[2][2]) {
        t.@"左を向く"();
        t.@"前に進む"();
    } else {
        t.@"右を向く"();
    }
    t.@"前に進む"();
}`,
    generation: generation.exceptions,
  },
  zigChallengeII8RewrittenCell: {
    title: '書き換えたセルを使う',
    program: `pub fn main() void {
    var grid = [2][3]u32{
        .{ <1-4>, 0, 1 },
        .{ 2, <1-3>, 0 },
    };
    grid[1][2] = grid[0][0] + grid[1][1];
    grid[0][1] = grid[1][2] - 1;
    const t = Turtle.init(grid[1][2], grid[0][1]);
    t.@"前に進む"();
}`,
    generation: generation.exceptions,
  },
  zigChallengeII8CopiedRow: {
    title: 'コピーした行と元の配列',
    program: `pub fn main() void {
    var grid = [2][2]u32{
        .{ <1-4>, 2 },
        .{ 3, <0-3> },
    };
    // 配列の行を代入すると、行がまるごとコピーされる。
    var row = grid[0];
    row[0] += 2;
    grid[0][1] = row[0];
    const t = Turtle.init(grid[0][0], grid[1][1]);
    var i: u32 = 0;
    while (i < grid[0][1] - row[1]) : (i += 1) {
        t.@"前に進む"();
    }
}`,
    generation: generation.exceptions,
  },
  zigChallengeII8LayerSelection: {
    title: '三次元配列の層を選ぶ',
    program: `pub fn main() void {
    const cube = [2][2][2]u32{
        .{ .{ 1, 2 }, .{ 0, 3 } },
        .{ .{ 4, 0 }, .{ 2, 1 } },
    };
    const layer = cube[<0-2>];
    const t = Turtle.init(layer[0][0] + <0-2>, layer[1][1]);
    t.@"前に進む"();
    t.@"右を向く"();
}`,
    generation: generation.exceptions,
  },
  zigChallengeII8CrossLayerSum: {
    title: '層をまたいで足す',
    program: `pub fn main() void {
    const cube = [2][2][2]u32{
        .{ .{ <0-2>, 1 }, .{ 2, 0 } },
        .{ .{ 1, 0 }, .{ 0, <1-3> } },
    };
    var x: u32 = 0;
    var y: u32 = 0;
    for (0..2) |k| {
        x += cube[k][0][0];
        y += cube[k][1][1];
    }
    const t = Turtle.init(x, y);
    t.@"前に進む"();
    t.@"左を向く"();
}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
