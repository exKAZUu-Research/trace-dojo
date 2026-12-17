import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigStaticCall: {
    title: 'selfを取らない関数(1)',
    program: `pub fn main() void {
    const t1 = Turtle.init(<0-3>, <0-3>);
    Controller.moveTwoSteps(t1);
    const t2 = Turtle.init(<4-7>, <2-5>);
    Controller.moveTwoSteps(t2);
}

const Controller = struct {
    fn moveTwoSteps(t: Turtle) void {
        t.@"前に進む"();
        t.@"前に進む"();
    }
};`,
  },
  zigStaticNested: {
    title: 'selfを取らない関数(2)',
    program: `pub fn main() void {
    const t1 = Turtle.init(0, 0);
    const t2 = Turtle.init(<4-6>, <4-6>);
    Controller.drawSquare(t1, <3-5>);
    Controller.drawSquare(t2, 2);
}

const Controller = struct {
    fn drawSquare(t: Turtle, size: i32) void {
        for (0..4) |_| {
            Controller.drawLine(t, size - 1);
            t.@"右を向く"();
        }
    }

    fn drawLine(t: Turtle, n: i32) void {
        var i: i32 = 0;
        while (i < n) : (i += 1) {
            t.@"前に進む"();
        }
    }
};`,
  },
  zigStaticCount: {
    title: '構造体の中の変数(1)',
    program: `pub fn main() void {
    const t1 = Turtle.init(<0-3>, 1);
    Controller.moveTwoSteps(t1);
    const t2 = Turtle.init(<4-7>, 3);
    Controller.moveTwoSteps(t2);
    const t3 = Turtle.init(Controller.stepCount, 0);
    t3.@"前に進む"();
}

const Controller = struct {
    var stepCount: i32 = <0-3>;

    fn moveTwoSteps(t: Turtle) void {
        t.@"前に進む"();
        stepCount += 1;
        t.@"前に進む"();
        stepCount += 1;
    }
};`,
  },
  zigSharedSpeed: {
    title: '構造体の中の変数(2)',
    program: `pub fn main() void {
    var w1 = Walker.init(<0-3>);
    w1.forward();
    Settings.speed = <1-4>;
    var w2 = Walker.init(<4-7>);
    w1.forward();
    w2.forward();
}

const Settings = struct {
    var speed: i32 = 3;
};

const Walker = struct {
    t: Turtle,

    fn init(x: i32) Walker {
        return .{ .t = Turtle.init(x, 0) };
    }

    fn forward(self: *Walker) void {
        var i: i32 = 0;
        while (i < Settings.speed) : (i += 1) {
            self.t.@"前に進む"();
        }
    }
};`,
  },
  zigSpeedUp: {
    title: '構造体の中の変数(3)',
    program: `pub fn main() void {
    var line = Line.init(0, 0);
    var square = Square.init(<2-4>, <0-4>);
    line.draw();
    square.draw();
    Settings.speed = 2;
    line.draw();
}

const Settings = struct {
    var speed: i32 = <1-3>;
};

const Line = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Line {
        return .{ .t = Turtle.init(x, y) };
    }

    fn draw(self: *Line) void {
        var i: i32 = 0;
        while (i < Settings.speed) : (i += 1) {
            self.t.@"前に進む"();
        }
        Settings.speed += 1;
    }
};

const Square = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Square {
        return .{ .t = Turtle.init(x, y) };
    }

    fn draw(self: *Square) void {
        for (0..4) |_| {
            var j: i32 = 0;
            while (j < Settings.speed) : (j += 1) {
                self.t.@"前に進む"();
            }
            self.t.@"右を向く"();
        }
    }
};`,
  },
  zigBasePlusShared: {
    title: '構造体の中の変数(4)',
    program: `pub fn main() void {
    var w1 = Walker.init(<0-3>, 0);
    var w2 = Walker.init(<4-7>, 0);
    w1.forward();
    w2.forward();
    w1.base += 1;
    Settings.extra += 1;
    w1.forward();
    w2.forward();
}

const Settings = struct {
    var extra: i32 = <0-2>;
};

const Walker = struct {
    t: Turtle,
    base: i32,

    fn init(x: i32, y: i32) Walker {
        return .{ .t = Turtle.init(x, y), .base = 1 };
    }

    fn forward(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.base + Settings.extra) : (i += 1) {
            self.t.@"前に進む"();
        }
    }
};`,
  },
  zigChallengeII4ConstructionTotal: {
    title: '作った後で共有の個数を読む',
    program: `pub fn main() void {
    var a = Shared.init(<0-3>);
    a.mark();
    var b = Shared.init(<4-6>);
    a.mark();
    b.mark();
    b.t.@"左を向く"();
    b.t.@"前に進む"();
}

const Shared = struct {
    t: Turtle,
    var total: i32 = 0;

    fn init(x: i32) Shared {
        Shared.total += 1;
        return .{ .t = Turtle.init(x, <0-6>) };
    }

    fn mark(self: *Shared) void {
        if (Shared.total == 2) {
            self.t.@"右を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII4CommonBudget: {
    title: '二つの値で残りを分け合う',
    program: `pub fn main() void {
    var a = Shared.init(<0-3>);
    var b = Shared.init(<4-6>);
    a.use();
    b.use();
    a.use();
    b.use();
}

const Shared = struct {
    t: Turtle,
    var left: i32 = 3;

    fn init(x: i32) Shared {
        const t = Turtle.init(x, <0-6>);
        t.@"右を向く"();
        return .{ .t = t };
    }

    fn use(self: *Shared) void {
        if (Shared.left > 0) {
            self.t.@"前に進む"();
            Shared.left -= 1;
        }
        self.t.@"左を向く"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII4DefaultSnapshot: {
    title: '共有の初期値を写した時点',
    program: `pub fn main() void {
    var a = Shared.init(<0-3>);
    Shared.defaultMode = 2;
    var b = Shared.init(<5-7>);
    a.move();
    b.move();
    a.move();
}

const Shared = struct {
    t: Turtle,
    mode: i32,
    var defaultMode: i32 = 1;

    fn init(x: i32) Shared {
        return .{ .t = Turtle.init(x, <1-7>), .mode = Shared.defaultMode };
    }

    fn move(self: *Shared) void {
        if (self.mode == 1) {
            self.t.@"右を向く"();
        } else {
            self.t.@"左を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII4ResetShared: {
    title: '共有の回数を初めに戻す',
    program: `pub fn main() void {
    var a = Shared.init(<0-3>);
    var b = Shared.init(<3-6>);
    a.act();
    b.act();
    Shared.reset();
    b.act();
}

const Shared = struct {
    t: Turtle,
    var count: i32 = 0;

    fn init(x: i32) Shared {
        const t = Turtle.init(x, <0-6>);
        t.@"右を向く"();
        return .{ .t = t };
    }

    fn reset() void {
        Shared.count = 0;
    }

    fn act(self: *Shared) void {
        Shared.count += 1;
        if (Shared.count == 1) {
            self.t.@"左を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII4PairUtility: {
    title: '二匹の亀を渡す順番',
    program: `pub fn main() void {
    const a = Turtle.init(<0-2>, <0-6>);
    const b = Turtle.init(<5-7>, <0-6>);
    Utility.cross(a, b);
    a.@"前に進む"();
    b.@"後に戻る"();
    Utility.cross(b, a);
}

const Utility = struct {
    fn cross(first: Turtle, second: Turtle) void {
        first.@"右を向く"();
        second.@"左を向く"();
        first.@"前に進む"();
        second.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII4LocalAndGlobal: {
    title: '自分の回数と全体の回数',
    program: `pub fn main() void {
    var a = Shared.init(<0-3>);
    var b = Shared.init(<5-7>);
    a.act();
    b.act();
    a.act();
}

const Shared = struct {
    t: Turtle,
    own: i32,
    var total: i32 = 0;

    fn init(x: i32) Shared {
        return .{ .t = Turtle.init(x, <0-6>), .own = 0 };
    }

    fn act(self: *Shared) void {
        self.own += 1;
        Shared.total += 1;
        if (self.own == Shared.total) {
            self.t.@"右を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII4OffsetReturn: {
    title: '共有のずれを使う計算',
    program: `pub fn main() void {
    const first = Offset.position(<0-3>);
    const a = Turtle.init(first, <0-6>);
    Offset.shift = <3-5>;
    const second = Offset.position(1);
    const b = Turtle.init(second, <0-6>);
    a.@"前に進む"();
    b.@"右を向く"();
    b.@"前に進む"();
    a.@"左を向く"();
    a.@"前に進む"();
    b.@"左を向く"();
    b.@"前に進む"();
}

const Offset = struct {
    var shift: i32 = 1;

    fn position(origin: i32) i32 {
        return origin + Offset.shift;
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII4IssuedNumber: {
    title: '作られた順の番号を覚える',
    program: `pub fn main() void {
    var a = Shared.init(<0-3>);
    var b = Shared.init(<5-7>);
    a.mark();
    b.mark();
    a.mark();
}

const Shared = struct {
    t: Turtle,
    number: i32,
    var sequence: i32 = 0;

    fn init(x: i32) Shared {
        const number = Shared.sequence;
        Shared.sequence += 1;
        return .{ .t = Turtle.init(x, <1-7>), .number = number };
    }

    fn mark(self: *Shared) void {
        if (self.number == 0) {
            self.t.@"右を向く"();
        } else {
            self.t.@"左を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
