import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigEmbedLine: {
    title: '構造体の組み合わせ(1)',
    program: `pub fn main() void {
    var c = Curve.init(<0-5>);
    c.drawCurve();
}

const Line = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Line {
        return .{ .t = Turtle.init(x, y) };
    }

    fn drawLine(self: *Line) void {
        self.t.@"前に進む"();
        self.t.@"前に進む"();
    }
};

const Curve = struct {
    line: Line,

    fn init(p: i32) Curve {
        return .{ .line = Line.init(p, p) };
    }

    fn drawCurve(self: *Curve) void {
        self.line.drawLine();
        self.line.t.@"右を向く"();
        self.line.drawLine();
    }
};`,
  },
  zigEmbedOutside: {
    title: '構造体の組み合わせ(2)',
    program: `pub fn main() void {
    var c = Curve.init(<0-3>);
    c.drawCurve();
    c.line.drawLine();
}

const Line = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Line {
        return .{ .t = Turtle.init(x, y) };
    }

    fn drawLine(self: *Line) void {
        self.t.@"前に進む"();
        self.t.@"前に進む"();
    }
};

const Curve = struct {
    line: Line,

    fn init(p: i32) Curve {
        return .{ .line = Line.init(p, p + <1-3>) };
    }

    fn drawCurve(self: *Curve) void {
        self.line.drawLine();
        self.line.t.@"右を向く"();
        self.line.drawLine();
    }
};`,
  },
  zigEmbedTwice: {
    title: '構造体の組み合わせ(3)',
    program: `pub fn main() void {
    var s = Square.init(<0-5>, <0-5>);
    s.drawSquare();
}

const Line = struct {
    t: Turtle,

    fn drawLine(self: *Line) void {
        self.t.@"前に進む"();
        self.t.@"前に進む"();
    }
};

const Curve = struct {
    line: Line,

    fn drawCurve(self: *Curve) void {
        self.line.drawLine();
        self.line.t.@"右を向く"();
        self.line.drawLine();
    }
};

const Square = struct {
    curve: Curve,

    fn init(x: i32, y: i32) Square {
        return .{ .curve = .{ .line = .{ .t = Turtle.init(x, y) } } };
    }

    fn drawSquare(self: *Square) void {
        self.curve.drawCurve();
        self.curve.line.t.@"右を向く"();
        self.curve.drawCurve();
    }
};`,
  },
  zigSameName: {
    title: '同じ名前のメソッド(1)',
    program: `pub fn main() void {
    var f = Fast.init(<0-7>, <0-2>);
    f.draw();
    f.base.draw();
}

const Walker = struct {
    t: Turtle,

    fn draw(self: *Walker) void {
        self.t.@"前に進む"();
        self.t.@"前に進む"();
    }
};

const Fast = struct {
    base: Walker,

    fn init(x: i32, y: i32) Fast {
        return .{ .base = .{ .t = Turtle.init(x, y) } };
    }

    fn draw(self: *Fast) void {
        self.base.t.@"前に進む"();
        self.base.t.@"前に進む"();
        self.base.t.@"前に進む"();
    }
};`,
  },
  zigWrapLength: {
    title: '同じ名前のメソッド(2)',
    program: `pub fn main() void {
    var s = SuperFast.init(<0-7>, 0, <1-3>);
    s.drawLine();
}

const Walker = struct {
    t: Turtle,
    steps: i32,

    fn length(self: *Walker) i32 {
        return self.steps;
    }
};

const Fast = struct {
    base: Walker,

    fn length(self: *Fast) i32 {
        return self.base.length() + 1;
    }
};

const SuperFast = struct {
    fast: Fast,

    fn init(x: i32, y: i32, steps: i32) SuperFast {
        return .{ .fast = .{ .base = .{ .t = Turtle.init(x, y), .steps = steps } } };
    }

    fn length(self: *SuperFast) i32 {
        return self.fast.length() + 1;
    }

    fn drawLine(self: *SuperFast) void {
        var i: i32 = 0;
        while (i < self.length()) : (i += 1) {
            self.fast.base.t.@"前に進む"();
        }
    }
};`,
  },
  zigUnionDraw: {
    title: 'タグ付き共用体で振り分けよう(1)',
    program: `pub fn main() void {
    const shapes = [_]Shape{
        .{ .line = Line.init(<0-4>, 0) },
        .{ .fast = Fast.init(<4-7>) },
    };
    for (shapes) |s| {
        s.draw();
    }
}

const Shape = union(enum) {
    line: Line,
    fast: Fast,

    fn draw(self: Shape) void {
        switch (self) {
            .line => |l| l.draw(),
            .fast => |f| f.draw(),
        }
    }
};

const Line = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Line {
        return .{ .t = Turtle.init(x, y) };
    }

    fn draw(self: Line) void {
        for (0..2) |_| {
            self.t.@"前に進む"();
        }
    }
};

const Fast = struct {
    t: Turtle,

    fn init(p: i32) Fast {
        return .{ .t = Turtle.init(p, p - 4) };
    }

    fn draw(self: Fast) void {
        for (0..3) |_| {
            self.t.@"前に進む"();
        }
    }
};`,
  },
  zigUnionTurn: {
    title: 'タグ付き共用体で振り分けよう(2)',
    program: `pub fn main() void {
    const shapes = [_]Shape{
        .{ .line = Line.init(<0-3>, <0-2>) },
        .{ .curve = Curve.init(<3-5>) },
    };
    for (shapes) |s| {
        s.draw();
        s.turn();
        s.draw();
    }
}

const Shape = union(enum) {
    line: Line,
    curve: Curve,

    fn draw(self: Shape) void {
        switch (self) {
            .line => |l| l.draw(),
            .curve => |c| c.draw(),
        }
    }

    fn turn(self: Shape) void {
        switch (self) {
            .line => |l| l.t.@"右を向く"(),
            .curve => |c| c.t.@"右を向く"(),
        }
    }
};

const Line = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Line {
        return .{ .t = Turtle.init(x, y) };
    }

    fn draw(self: Line) void {
        self.t.@"前に進む"();
        self.t.@"前に進む"();
    }
};

const Curve = struct {
    t: Turtle,

    fn init(p: i32) Curve {
        return .{ .t = Turtle.init(p - 3, p + 1) };
    }

    fn draw(self: Curve) void {
        self.t.@"前に進む"();
        self.t.@"右を向く"();
        self.t.@"前に進む"();
    }
};`,
  },
  zigChallengeII5OuterCounter: {
    title: '外側から中の回数を変える',
    program: `pub fn main() void {
    var b = Boost.init(<0-5>, <0-4>);
    b.base.act();
    b.boost();
    b.base.act();
    b.base.act();
}

const Base = struct {
    t: Turtle,
    count: i32,

    fn act(self: *Base) void {
        self.count += 1;
        if (self.count > 2) {
            self.t.@"右を向く"();
        }
        self.t.@"前に進む"();
    }
};

const Boost = struct {
    base: Base,

    fn init(x: i32, y: i32) Boost {
        return .{ .base = .{ .t = Turtle.init(x, y), .count = 0 } };
    }

    fn boost(self: *Boost) void {
        self.base.count += 2;
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII5ReverseOrder: {
    title: '共用体の種類で変わる順番',
    program: `pub fn main() void {
    const a: Mover = .{ .plain = .{ .t = Turtle.init(<0-3>, <1-7>) } };
    const b: Mover = .{ .reverse = .{ .t = Turtle.init(<4-6>, <0-6>) } };
    a.act();
    b.act();
    a.act();
    b.act();
}

const Mover = union(enum) {
    plain: Plain,
    reverse: Reverse,

    fn act(self: Mover) void {
        switch (self) {
            .plain => |p| p.act(),
            .reverse => |r| r.act(),
        }
    }
};

const Plain = struct {
    t: Turtle,

    fn act(self: Plain) void {
        self.t.@"右を向く"();
        self.t.@"前に進む"();
    }
};

const Reverse = struct {
    t: Turtle,

    fn act(self: Reverse) void {
        self.t.@"前に進む"();
        self.t.@"右を向く"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII5AppendedBack: {
    title: '中の動作の後で一歩戻る',
    program: `pub fn main() void {
    var a = Returner.init(<1-5>, <0-5>);
    a.act();
    a.base.t.@"左を向く"();
    a.act();
    a.base.t.@"前に進む"();
}

const Base = struct {
    t: Turtle,

    fn act(self: *Base) void {
        self.t.@"前に進む"();
        self.t.@"右を向く"();
        self.t.@"前に進む"();
    }
};

const Returner = struct {
    base: Base,

    fn init(x: i32, y: i32) Returner {
        return .{ .base = .{ .t = Turtle.init(x, y) } };
    }

    fn act(self: *Returner) void {
        self.base.act();
        self.base.t.@"後に戻る"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII5ShiftedInit: {
    title: '中へ渡す値を外側で変える',
    program: `pub fn main() void {
    var a = Shifted.init(1, <1-6>);
    a.base.act();
    a.base.act();
    a.base.t.@"左を向く"();
    a.base.act();
}

const Base = struct {
    t: Turtle,
    mode: i32,

    fn init(value: i32, x: i32) Base {
        return .{ .t = Turtle.init(x, <0-4>), .mode = value };
    }

    fn act(self: *Base) void {
        if (self.mode == 2) {
            self.t.@"右を向く"();
        }
        self.t.@"前に進む"();
        self.mode -= 1;
    }
};

const Shifted = struct {
    base: Base,

    fn init(value: i32, x: i32) Shifted {
        var s: Shifted = .{ .base = Base.init(value + 1, x) };
        s.base.mode += 1;
        return s;
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII5ReboundUnion: {
    title: '入れ直した共用体の値',
    program: `pub fn main() void {
    const a: Mover = .{ .left = .{ .t = Turtle.init(<1-3>, <1-6>) } };
    const b: Mover = .{ .right = .{ .t = Turtle.init(<4-6>, <0-6>) } };
    var selected = a;
    selected.act();
    selected = b;
    selected.act();
    selected = a;
    selected.act();
    b.act();
}

const Mover = union(enum) {
    left: Left,
    right: Right,

    fn act(self: Mover) void {
        switch (self) {
            .left => |l| l.act(),
            .right => |r| r.act(),
        }
    }
};

const Left = struct {
    t: Turtle,

    fn act(self: Left) void {
        self.t.@"左を向く"();
        self.t.@"前に進む"();
    }
};

const Right = struct {
    t: Turtle,

    fn act(self: Right) void {
        self.t.@"前に進む"();
        self.t.@"右を向く"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII5ArrayDispatch: {
    title: '配列から選んだ共用体の動作',
    program: `pub fn main() void {
    const a: Mover = .{ .corner = .{ .t = Turtle.init(<1-5>, <1-5>) } };
    const choices = [_]Mover{ .{ .retreat = .{ .t = Turtle.init(<0-1>, 6) } }, a };
    const first = choices[0];
    const second = choices[1];
    first.act();
    second.act();
    first.act();
}

const Mover = union(enum) {
    corner: Corner,
    retreat: Retreat,

    fn act(self: Mover) void {
        switch (self) {
            .corner => |c| c.act(),
            .retreat => |r| r.act(),
        }
    }
};

const Corner = struct {
    t: Turtle,

    fn act(self: Corner) void {
        self.t.@"右を向く"();
        self.t.@"前に進む"();
        self.t.@"左を向く"();
    }
};

const Retreat = struct {
    t: Turtle,

    fn act(self: Retreat) void {
        self.t.@"後に戻る"();
        self.t.@"左を向く"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII5ThreeLayers: {
    title: '三段の組み合わせを順に呼ぶ',
    program: `pub fn main() void {
    var a = Last.init(<0-4>, <0-5>);
    a.act();
    a.middle.base.t.@"右を向く"();
    a.act();
    a.middle.base.t.@"後に戻る"();
}

const Base = struct {
    t: Turtle,

    fn act(self: *Base) void {
        self.t.@"前に進む"();
        self.t.@"右を向く"();
    }
};

const Middle = struct {
    base: Base,

    fn act(self: *Middle) void {
        self.base.act();
        self.base.t.@"前に進む"();
    }
};

const Last = struct {
    middle: Middle,

    fn init(x: i32, y: i32) Last {
        return .{ .middle = .{ .base = .{ .t = Turtle.init(x, y) } } };
    }

    fn act(self: *Last) void {
        self.middle.act();
        self.middle.base.t.@"左を向く"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII5AlternateBase: {
    title: '回数によって中の動作を使う',
    program: `pub fn main() void {
    var a = Alternating.init(<0-4>, <0-4>);
    a.act();
    a.act();
    a.act();
    a.act();
}

const Base = struct {
    t: Turtle,

    fn act(self: *Base) void {
        self.t.@"前に進む"();
    }
};

const Alternating = struct {
    base: Base,
    count: u32,

    fn init(x: i32, y: i32) Alternating {
        return .{ .base = .{ .t = Turtle.init(x, y) }, .count = 0 };
    }

    fn act(self: *Alternating) void {
        self.count += 1;
        if (self.count % 2 == 1) {
            self.base.act();
        } else {
            self.base.t.@"右を向く"();
            self.base.t.@"前に進む"();
        }
    }
};`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
