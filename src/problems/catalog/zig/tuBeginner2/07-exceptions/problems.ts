import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigError1: {
    title: 'エラーを返そう(1)',
    program: `fn drawLine(t: Turtle) !void {
    var i: i32 = 0;
    while (i < 4) : (i += 1) {
        if (!t.@"前に進めるか"()) {
            return error.Blocked;
        }
        t.@"前に進む"();
    }
}

pub fn main() void {
    const t = Turtle.init(<0-6>, <3-6>);
    drawLine(t) catch {
        t.@"右を向く"();
        t.@"前に進む"();
    };
}`,
  },
  zigError2: {
    title: 'エラーを返そう(2)',
    program: `fn drawLine(t: Turtle) !void {
    var i: i32 = 0;
    while (i < 4) : (i += 1) {
        if (!t.@"前に進めるか"()) {
            return error.Blocked;
        }
        t.@"前に進む"();
    }
}

fn drawTwice(t: Turtle) !void {
    try drawLine(t);
    try drawLine(t);
    t.@"左を向く"();
}

pub fn main() void {
    const t = Turtle.init(<0-6>, <0-3>);
    drawTwice(t) catch {
        t.@"右を向く"();
        t.@"前に進む"();
        t.@"左を向く"();
    };
}`,
  },
  zigError3: {
    title: 'エラーを返そう(3)',
    program: `fn drawLine(t: Turtle) !void {
    // エラーで関数を抜けるときだけ実行される。
    errdefer t.@"右を向く"();
    var i: i32 = 0;
    while (i < 4) : (i += 1) {
        if (!t.@"前に進めるか"()) {
            return error.Blocked;
        }
        t.@"前に進む"();
    }
}

fn drawTwice(t: Turtle) !void {
    try drawLine(t);
    try drawLine(t);
}

pub fn main() void {
    const t = Turtle.init(<0-6>, <0-3>);
    drawTwice(t) catch {
        t.@"前に進む"();
        t.@"右を向く"();
    };
}`,
  },
  zigError4: {
    title: 'エラーを返そう(4)',
    program: `fn walk(t: Turtle, limit: i32) !i32 {
    var count: i32 = 0;
    while (count < limit) : (count += 1) {
        if (!t.@"前に進めるか"()) {
            return error.Blocked;
        }
        t.@"前に進む"();
    }
    return count;
}

pub fn main() void {
    const t = Turtle.init(<0-6>, <2-5>);
    // エラーになったときは、catch の後ろの値を使う。
    const a = walk(t, 1) catch 0;
    t.@"右を向く"();
    const b = walk(t, 9) catch 2;
    t.@"右を向く"();
    var i: i32 = 0;
    while (i < a + b) : (i += 1) {
        t.@"前に進む"();
    }
}`,
  },
  zigOwnError1: {
    title: '独自のエラー集合(1)',
    program: `const MoveError = error{OutOfBoard};

fn walk(t: Turtle) MoveError!void {
    var i: i32 = 0;
    while (i < 4) : (i += 1) {
        if (!t.@"前に進めるか"()) {
            return error.OutOfBoard;
        }
        t.@"前に進む"();
    }
}

fn drawLine(t: Turtle) void {
    walk(t) catch {
        t.@"右を向く"();
        t.@"前に進む"();
    };
}

pub fn main() void {
    const t = Turtle.init(<0-6>, <0-3>);
    drawLine(t);
    drawLine(t);
}`,
  },
  zigOwnError2: {
    title: '独自のエラー集合(2)',
    program: `const MoveError = error{ OutOfBoard, Painted };

fn drawSquare(t: Turtle) MoveError!void {
    var i: i32 = 0;
    while (i < 4) : (i += 1) {
        if (!t.@"前に進めるか"()) {
            return error.OutOfBoard;
        }
        if (t.@"前のマスが塗られているか"()) {
            return error.Painted;
        }
        t.@"前に進む"();
        t.@"右を向く"();
    }
}

pub fn main() void {
    const t = Turtle.init(<0-6>, <0-6>);
    drawSquare(t) catch |err| switch (err) {
        error.OutOfBoard => {
            t.@"右を向く"();
            t.@"前に進む"();
        },
        error.Painted => {
            t.@"前に進む"();
            t.@"左を向く"();
        },
    };
}`,
  },
  zigOwnError3: {
    title: '独自のエラー集合(3)',
    program: `const BoardError = error{OutOfBoard};
const PaintError = error{Painted};

// || で二つのエラー集合をまとめる。
fn drawSquare(t: Turtle) (BoardError || PaintError)!void {
    var i: i32 = 0;
    while (i < 4) : (i += 1) {
        var j: i32 = 0;
        while (j < 2) : (j += 1) {
            if (!t.@"前に進めるか"()) {
                return error.OutOfBoard;
            }
            if (t.@"前のマスが塗られているか"()) {
                return error.Painted;
            }
            t.@"前に進む"();
        }
        t.@"右を向く"();
    }
}

pub fn main() void {
    const t = Turtle.init(<5-7>, <0-5>);
    drawSquare(t) catch {
        t.@"左を向く"();
        t.@"左を向く"();
        t.@"前に進む"();
    };
}`,
  },
  zigOwnError4: {
    title: '独自のエラー集合(4)',
    program: `const MoveError = error{ OutOfBoard, Painted };

fn drawSquare(t: Turtle, size: i32) MoveError!void {
    var i: i32 = 0;
    while (i < 4) : (i += 1) {
        var j: i32 = 0;
        while (j < size) : (j += 1) {
            if (!t.@"前に進めるか"()) {
                return error.OutOfBoard;
            }
            if (t.@"前のマスが塗られているか"()) {
                return error.Painted;
            }
            t.@"前に進む"();
        }
        t.@"右を向く"();
    }
}

pub fn main() void {
    const t = Turtle.init(<3-5>, <3-5>);
    var n: i32 = 1;
    while (n <= 3) : (n += 1) {
        // 毎回エラーを受け止めるので、繰り返しは止まらない。
        drawSquare(t, n) catch {
            t.@"右を向く"();
            t.@"右を向く"();
        };
    }
}`,
  },
  zigChallengeII7ValidateBeforeMove: {
    title: '進む前に引数を確かめる',
    program: `fn advance(t: Turtle, steps: i32) !void {
    if (steps < 0) {
        return error.Negative;
    }
    var i: i32 = 0;
    while (i < steps) : (i += 1) {
        t.@"前に進む"();
    }
}

pub fn main() void {
    const t = Turtle.init(<1-5>, <0-3>);
    advance(t, <1-3>) catch t.@"右を向く"();
    advance(t, -1) catch t.@"右を向く"();
    advance(t, 1) catch t.@"右を向く"();
}`,
    generation: generation.exceptions,
  },
  zigChallengeII7FuelEmpty: {
    title: '残りがなくなったエラー',
    program: `const Walker = struct {
    t: Turtle,
    fuel: i32,

    fn step(self: *Walker) !void {
        if (self.fuel == 0) {
            return error.Empty;
        }
        self.fuel -= 1;
        self.t.@"前に進む"();
    }
};

pub fn main() void {
    var w = Walker{ .t = Turtle.init(<1-6>, <0-3>), .fuel = <1-3> };
    var i: i32 = 0;
    while (i < 4) : (i += 1) {
        w.step() catch w.t.@"右を向く"();
    }
}`,
    generation: generation.exceptions,
  },
  zigChallengeII7SkippedSuffix: {
    title: 'try の後ろで飛ばされる命令',
    program: `fn check(n: i32) !void {
    if (n > 2) {
        return error.TooFar;
    }
}

fn route(t: Turtle, first: i32, second: i32) !void {
    try check(first);
    t.@"前に進む"();
    try check(second);
    t.@"前に進む"();
    t.@"右を向く"();
}

pub fn main() void {
    const t = Turtle.init(<1-6>, <0-5>);
    route(t, <1-3>, <3-5>) catch t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.exceptions,
  },
  zigChallengeII7IfErrorElse: {
    title: '値とエラーを if で分ける',
    program: `fn measure(n: i32) !i32 {
    if (n > 3) {
        return error.TooLong;
    }
    return n + 1;
}

fn draw(t: Turtle, n: i32) void {
    if (measure(n)) |length| {
        var i: i32 = 0;
        while (i < length) : (i += 1) {
            t.@"前に進む"();
        }
    } else |_| {
        t.@"右を向く"();
    }
}

pub fn main() void {
    const t = Turtle.init(<0-3>, <0-2>);
    draw(t, <1-3>);
    draw(t, <4-6>);
    draw(t, 1);
}`,
    generation: generation.exceptions,
  },
  zigChallengeII7UndoMove: {
    title: 'errdefer で戻す処理',
    program: `fn tryStep(t: Turtle, allowed: bool) !void {
    t.@"前に進む"();
    errdefer t.@"後に戻る"();
    if (!allowed) {
        return error.Refused;
    }
    t.@"右を向く"();
}

pub fn main() void {
    const t = Turtle.init(<1-5>, <1-5>);
    tryStep(t, true) catch {};
    tryStep(t, false) catch {};
    tryStep(t, true) catch {};
}`,
    generation: generation.exceptions,
  },
  zigChallengeII7SecondRequest: {
    title: '二度目の依頼で返るエラー',
    program: `const Gate = struct {
    t: Turtle,
    used: bool = false,

    fn pass(self: *Gate) !void {
        if (self.used) {
            return error.AlreadyUsed;
        }
        self.used = true;
        self.t.@"前に進む"();
        self.t.@"前に進む"();
    }
};

pub fn main() void {
    var a = Gate{ .t = Turtle.init(<0-3>, <0-3>) };
    var b = Gate{ .t = Turtle.init(<4-7>, <0-3>) };
    a.pass() catch a.t.@"右を向く"();
    a.pass() catch a.t.@"右を向く"();
    b.pass() catch b.t.@"左を向く"();
}`,
    generation: generation.exceptions,
  },
  zigChallengeII7LeaveWholeLoop: {
    title: 'ループ全体を抜けるエラー',
    program: `fn stepWithin(t: Turtle, i: i32, limit: i32) !void {
    if (i >= limit) {
        return error.Limit;
    }
    t.@"前に進む"();
}

fn march(t: Turtle, limit: i32) !void {
    var i: i32 = 0;
    while (i < 5) : (i += 1) {
        try stepWithin(t, i, limit);
        t.@"右を向く"();
        t.@"左を向く"();
    }
}

pub fn main() void {
    const t = Turtle.init(<0-6>, <0-3>);
    march(t, <1-4>) catch {
        t.@"右を向く"();
        t.@"前に進む"();
    };
}`,
    generation: generation.exceptions,
  },
  zigChallengeII7Translated: {
    title: '別のエラーに変えて返す',
    program: `const LowError = error{Wall};
const HighError = error{ Stuck, Lost };

fn low(t: Turtle) LowError!void {
    var i: i32 = 0;
    while (i < 3) : (i += 1) {
        if (!t.@"前に進めるか"()) {
            return error.Wall;
        }
        t.@"前に進む"();
    }
}

fn high(t: Turtle) HighError!void {
    low(t) catch return error.Stuck;
    t.@"右を向く"();
}

pub fn main() void {
    const t = Turtle.init(<1-7>, <4-6>);
    high(t) catch |err| switch (err) {
        error.Stuck => t.@"左を向く"(),
        error.Lost => t.@"右を向く"(),
    };
    t.@"前に進む"();
}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
