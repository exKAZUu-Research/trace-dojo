import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigStd1: {
    title: 'std を使おう(1)',
    program: `// 標準ライブラリ std を読み込む。
const std = @import("std");

const lines = struct {
    pub fn draw(t: Turtle, length: i32) void {
        var i: i32 = 0;
        while (i < length) : (i += 1) {
            t.@"前に進む"();
        }
    }
};

pub fn main() void {
    const t = Turtle.init(<0-7>, 0);
    // std.math.clamp(x, lo, hi) は、x を lo 以上 hi 以下に収めた値を返す。
    const length = std.math.clamp(<4-9>, 1, 5);
    lines.draw(t, length);
    lines.draw(t, std.math.clamp(<0-2>, 1, 5));
}`,
  },
  zigStd2: {
    title: 'std を使おう(2)',
    program: `const std = @import("std");

const lines = struct {
    pub fn draw(t: Turtle, length: i32) void {
        var i: i32 = 0;
        while (i < length) : (i += 1) {
            bold(t);
        }
    }

    fn bold(t: Turtle) void {
        t.@"右を向く"();
        t.@"前に進む"();
        t.@"左を向く"();
        t.@"前に進む"();
        t.@"左を向く"();
        t.@"前に進む"();
        t.@"右を向く"();
    }
};

pub fn main() void {
    const t = Turtle.init(<0-6>, <0-3>);
    // std.math.pow(i32, a, b) は、a の b 乗を返す。
    lines.draw(t, std.math.pow(i32, 2, <0-2>));
}`,
  },
  zigStd3: {
    title: 'std を使おう(3)',
    program: `const std = @import("std");

fn command(t: Turtle, name: []const u8) void {
    // std.mem.eql(u8, a, b) は、二つの文字列が等しいかを返す。
    if (std.mem.eql(u8, name, "up")) {
        t.@"前に進む"();
    } else if (std.mem.eql(u8, name, "right")) {
        t.@"右を向く"();
        t.@"前に進む"();
        t.@"左を向く"();
    }
}

pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    command(t, "up");
    command(t, "right");
    command(t, "down");
    command(t, "up");
    command(t, "right");
}`,
  },
  zigOptional1: {
    title: 'オプショナルの引数(1)',
    program: `fn drawLine(t: Turtle, steps: ?i32) void {
    // steps が null なら 2 を使う。
    const n = steps orelse 2;
    var i: i32 = 0;
    while (i < n) : (i += 1) {
        t.@"前に進む"();
    }
}

pub fn main() void {
    const t = Turtle.init(<0-4>, <0-3>);
    drawLine(t, <1-3>);
    t.@"右を向く"();
    drawLine(t, null);
}`,
  },
  zigOptional2: {
    title: 'オプショナルの引数(2)',
    program: `fn largest(a: i32, b: i32, c: ?i32) i32 {
    const third = c orelse 0;
    if (a >= b and a >= third) return a;
    if (b >= third) return b;
    return third;
}

fn drawLine(t: Turtle, steps: i32) void {
    var i: i32 = 0;
    while (i < steps) : (i += 1) {
        t.@"前に進む"();
    }
}

pub fn main() void {
    const t = Turtle.init(<4-7>, <1-4>);
    drawLine(t, largest(1, <2-4>, null));
    t.@"左を向く"();
    drawLine(t, largest(2, 1, <3-5>));
    t.@"左を向く"();
    drawLine(t, largest(<2-4>, 1, 2));
    t.@"左を向く"();
}`,
  },
  zigOptional3: {
    title: 'オプショナルの引数(3)',
    program: `fn move(t: Turtle, dy: i32, dx: ?i32) void {
    var y = dy;
    while (y > 0) : (y -= 1) t.@"前に進む"();
    while (y < 0) : (y += 1) t.@"後に戻る"();
    // dx が null でなければ、中身を x として使う。
    if (dx) |x| {
        var rest = x;
        t.@"右を向く"();
        while (rest > 0) : (rest -= 1) t.@"前に進む"();
        while (rest < 0) : (rest += 1) t.@"後に戻る"();
        t.@"左を向く"();
    }
}

pub fn main() void {
    const t = Turtle.init(<2-4>, <2-4>);
    move(t, <2-4>, null);
    move(t, -2, 2);
    move(t, -1, null);
    move(t, 0, -<3-5>);
}`,
  },
  zigStructArgument1: {
    title: '構造体の引数(1)',
    program: `fn drawLine(t: Turtle, options: struct { steps: i32 = 2, turn: bool = false }) void {
    if (options.turn) t.@"右を向く"();
    var i: i32 = 0;
    while (i < options.steps) : (i += 1) {
        t.@"前に進む"();
    }
}

pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    // 省いたフィールドには、既定の値が使われる。
    drawLine(t, .{});
    drawLine(t, .{ .turn = true });
    drawLine(t, .{ .steps = <1-3>, .turn = true });
}`,
  },
  zigStructArgument2: {
    title: '構造体の引数(2)',
    program: `const Liner = struct {
    t: Turtle,
    steps: i32 = 2,

    fn draw(self: Liner, options: struct { steps: ?i32 = null }) void {
        const n = options.steps orelse self.steps;
        var i: i32 = 0;
        while (i < n) : (i += 1) {
            self.t.@"前に進む"();
        }
    }
};

pub fn main() void {
    const a = Liner{ .t = Turtle.init(<5-7>, 0), .steps = 3 };
    a.draw(.{ .steps = 1 });
    const b = Liner{ .t = Turtle.init(<2-5>, 0) };
    b.draw(.{});
    const liners = [_]Liner{ a, b };
    for (liners) |liner| {
        liner.t.@"左を向く"();
        liner.draw(.{});
    }
}`,
  },
  zigStructArgument3: {
    title: '構造体の引数(3)',
    program: `const Liner = struct {
    t: Turtle,
    steps: i32 = 2,
    scale: i32 = 1,

    fn draw(self: Liner, options: struct { steps: ?i32 = null }) void {
        const n = (options.steps orelse self.steps) * self.scale;
        var i: i32 = 0;
        while (i < n) : (i += 1) {
            self.t.@"前に進む"();
        }
    }
};

pub fn main() void {
    const a = Liner{ .t = Turtle.init(<0-2>, 0) };
    a.draw(.{ .steps = 3 });
    const b = Liner{ .t = Turtle.init(<3-5>, 0), .steps = 1, .scale = 2 };
    b.draw(.{});
    const liners = [_]Liner{ a, b };
    for (liners) |liner| {
        liner.t.@"右を向く"();
        liner.draw(.{ .steps = 1 });
    }
}`,
  },
  zigChallengeII6StoredDefault: {
    title: 'null なら保存した値を使う',
    program: `const Dial = struct {
    t: Turtle,
    amount: i32,

    fn act(self: Dial, value: ?i32) void {
        if ((value orelse self.amount) > 0) {
            self.t.@"前に進む"();
        }
        self.t.@"右を向く"();
    }
};

pub fn main() void {
    var d = Dial{ .t = Turtle.init(<1-4>, <1-4>), .amount = 1 };
    d.act(null);
    d.amount = 0;
    d.act(null);
    d.act(<1-3>);
    d.amount = 2;
    d.act(null);
}`,
    generation: generation.modifiers,
  },
  zigChallengeII6PartialUpdate: {
    title: '渡したフィールドだけを変える設定',
    program: `const Dial = struct {
    t: Turtle,
    count: i32 = 0,
    right: bool = false,

    fn set(self: *Dial, options: struct { count: ?i32 = null, right: ?bool = null }) void {
        if (options.count) |c| self.count = c;
        if (options.right) |r| self.right = r;
    }

    fn move(self: Dial) void {
        if (self.right) self.t.@"右を向く"();
        if (self.count > 0) self.t.@"前に進む"();
    }
};

pub fn main() void {
    var d = Dial{ .t = Turtle.init(<1-4>, <1-4>) };
    d.set(.{ .count = <1-3> });
    d.set(.{ .right = true });
    d.move();
    d.set(.{ .right = false });
    d.move();
    d.set(.{ .count = 0, .right = true });
    d.move();
}`,
    generation: generation.modifiers,
  },
  zigChallengeII6ObjectOrDefault: {
    title: '渡した亀か、保存した亀か',
    program: `const Dial = struct {
    saved: Turtle,

    fn draw(self: Dial, target: ?Turtle) void {
        const t = target orelse self.saved;
        t.@"右を向く"();
        t.@"前に進む"();
    }
};

pub fn main() void {
    const a = Turtle.init(<1-3>, <2-5>);
    const b = Turtle.init(<4-6>, <2-5>);
    const d = Dial{ .saved = a };
    d.draw(null);
    d.draw(b);
    a.@"後に戻る"();
    d.draw(null);
    b.@"左を向く"();
}`,
    generation: generation.modifiers,
  },
  zigChallengeII6EmbeddedHelper: {
    title: '中に持つ構造体へ任せる動作',
    program: `const Walker = struct {
    t: Turtle,

    fn act(self: Walker, steps: i32) void {
        var i: i32 = 0;
        while (i < steps) : (i += 1) self.t.@"前に進む"();
        self.t.@"右を向く"();
    }
};

const Runner = struct {
    walker: Walker,
    stride: i32 = 2,

    fn act(self: Runner, steps: ?i32) void {
        self.walker.act(steps orelse self.stride);
        self.walker.t.@"右を向く"();
    }
};

pub fn main() void {
    const r = Runner{ .walker = .{ .t = Turtle.init(<1-4>, <0-3>) } };
    r.act(null);
    r.walker.act(<1-3>);
    r.act(1);
}`,
    generation: generation.modifiers,
  },
  zigChallengeII6NamedOrder: {
    title: 'フィールド名で渡す順番',
    program: `fn step(t: Turtle, options: struct { turns: i32 = 0, steps: i32 = 1 }) void {
    var i: i32 = 0;
    while (i < options.turns) : (i += 1) t.@"右を向く"();
    var j: i32 = 0;
    while (j < options.steps) : (j += 1) t.@"前に進む"();
}

pub fn main() void {
    const t = Turtle.init(<3-5>, <3-7>);
    step(t, .{ .steps = 2, .turns = <1-3> });
    step(t, .{ .turns = 1, .steps = <1-3> });
    step(t, .{});
}`,
    generation: generation.modifiers,
  },
  zigChallengeII6ClampedRequest: {
    title: '範囲に収めてから進む',
    program: `const std = @import("std");

const Mover = struct {
    t: Turtle,
    limit: i32,

    fn walk(self: Mover, request: i32) void {
        const n = std.math.clamp(request, 1, self.limit);
        var i: i32 = 0;
        while (i < n) : (i += 1) self.t.@"前に進む"();
        self.t.@"左を向く"();
    }
};

pub fn main() void {
    const m = Mover{ .t = Turtle.init(<3-6>, <0-3>), .limit = 3 };
    m.walk(<4-7>);
    m.walk(0);
    m.walk(<1-3>);
}`,
    generation: generation.modifiers,
  },
  zigChallengeII6OptionalTotal: {
    title: 'null を飛ばして足す合計',
    program: `fn total(values: [3]?i32) i32 {
    var sum: i32 = 0;
    for (values) |value| {
        sum += value orelse 0;
    }
    return sum;
}

pub fn main() void {
    const values = [3]?i32{ <1-3>, null, 2 };
    const t = Turtle.init(total(values), <0-3>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
