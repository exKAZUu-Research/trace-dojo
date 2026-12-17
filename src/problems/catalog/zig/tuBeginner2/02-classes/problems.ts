import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigStruct1: {
    title: '構造体を作ろう(1)',
    program: `pub fn main() void {
    var w = Walker{ .t = Turtle.init(<0-7>, <0-3>) };
    w.moveForward();
    w.speed = 1;
    w.moveForward();
}

const Walker = struct {
    t: Turtle,
    speed: i32 = <2-4>,

    fn moveForward(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.speed) : (i += 1) {
            self.t.@"前に進む"();
        }
    }
};`,
  },
  zigStruct2: {
    title: '構造体を作ろう(2)',
    program: `pub fn main() void {
    var w = Walker{ .t = Turtle.init(<0-3>, <0-3>) };
    w.moveDiagonally();
    w.steps = <2-4>;
    w.moveDiagonally();
}

const Walker = struct {
    t: Turtle,
    steps: i32 = 1,

    fn moveDiagonally(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.steps) : (i += 1) {
            self.t.@"前に進む"();
            self.t.@"右を向く"();
            self.t.@"前に進む"();
            self.t.@"左を向く"();
        }
    }
};`,
  },
  zigStruct3: {
    title: '構造体を作ろう(3)',
    program: `pub fn main() void {
    var s = Square{ .t = Turtle.init(<0-4>, <0-4>) };
    s.draw();
    s.size = <3-5>;
    s.draw();
}

const Square = struct {
    t: Turtle,
    size: usize = 2,

    fn draw(self: *Square) void {
        for (0..self.size * 4) |i| {
            if (i % self.size == self.size - 1) {
                self.t.@"右を向く"();
            } else {
                self.t.@"前に進む"();
            }
        }
    }
};`,
  },
  zigStruct4: {
    title: '構造体を作ろう(4)',
    program: `pub fn main() void {
    var p = Pair{ .fast = Turtle.init(<0-2>, 0), .slow = Turtle.init(<4-6>, 0) };
    p.moveForward();
    p.speed = 1;
    p.turnRight();
    p.moveForward();
}

const Pair = struct {
    fast: Turtle,
    slow: Turtle,
    speed: i32 = 2,

    fn moveForward(self: *Pair) void {
        var i: i32 = 0;
        while (i < self.speed) : (i += 1) {
            self.fast.@"前に進む"();
            self.fast.@"前に進む"();
            self.slow.@"前に進む"();
        }
    }

    fn turnRight(self: *Pair) void {
        self.fast.@"右を向く"();
        self.slow.@"右を向く"();
    }
};`,
  },
  zigStruct5: {
    title: '構造体を作ろう(5)',
    program: `pub fn main() void {
    var w = Walker{ .t = Turtle.init(<0-4>, <0-2>) };
    w.turnRight();
    w.moveForward();
    w.turnLeft();
    w.moveForward();
    w.moveForward();
}

const Walker = struct {
    t: Turtle,
    speed: i32 = 1,

    fn moveForward(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.speed) : (i += 1) {
            self.t.@"前に進む"();
        }
        self.speed += 1;
    }

    fn turnRight(self: *Walker) void {
        self.t.@"右を向く"();
    }

    fn turnLeft(self: *Walker) void {
        self.t.@"左を向く"();
    }
};`,
  },
  zigInit1: {
    title: 'init関数を使おう(1)',
    program: `pub fn main() void {
    var w = Walker.init(<0-7>, <0-2>, <2-4>);
    w.moveForward();
    w.speed = 1;
    w.moveForward();
}

const Walker = struct {
    t: Turtle,
    speed: i32,

    fn init(x: i32, y: i32, speed: i32) Walker {
        return .{ .t = Turtle.init(x, y), .speed = speed };
    }

    fn moveForward(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.speed) : (i += 1) {
            self.t.@"前に進む"();
        }
    }
};`,
  },
  zigInit2: {
    title: 'init関数を使おう(2)',
    program: `pub fn main() void {
    const p = Pilot.init(<0-6>, <0-3>, "FRFLFFF");
    p.operate();
}

const Pilot = struct {
    t: Turtle,
    operation: []const u8,

    fn init(x: i32, y: i32, operation: []const u8) Pilot {
        return .{ .t = Turtle.init(x, y), .operation = operation };
    }

    fn operate(self: Pilot) void {
        for (0..self.operation.len) |i| {
            switch (self.operation[i]) {
                'F' => self.t.@"前に進む"(),
                'R' => self.t.@"右を向く"(),
                else => self.t.@"左を向く"(),
            }
        }
    }
};`,
  },
  zigInit3: {
    title: 'init関数を使おう(3)',
    program: `pub fn main() void {
    const first = Turtle.init(<3-5>, <3-5>);
    const second = Turtle.init(0, 0);
    var mover = Mover.init(first);
    mover.moveSquare(3);
    mover.t = Turtle.init(<2-4>, 0);
    mover.moveSquare(3);
    // どの変数からも届かなくなった亀は、盤面から消えることとする。
    mover.t = second;
    mover.moveSquare(<2-4>);
}

const Mover = struct {
    t: Turtle,

    fn init(t: Turtle) Mover {
        return .{ .t = t };
    }

    fn moveSquare(self: Mover, size: usize) void {
        for (0..size * 4) |i| {
            if (i % size == size - 1) {
                self.t.@"右を向く"();
            } else {
                self.t.@"前に進む"();
            }
        }
    }
};`,
  },
  zigChallengeII2ConsumeMoves: {
    title: '残り回数を使うたびに減らす',
    program: `pub fn main() void {
    var b = Budget.init(2);
    b.use();
    b.t.@"右を向く"();
    b.use();
    b.use();
    b.t.@"左を向く"();
    b.t.@"後に戻る"();
}

const Budget = struct {
    t: Turtle,
    remaining: i32,

    fn init(amount: i32) Budget {
        return .{ .t = Turtle.init(<1-5>, <1-5>), .remaining = amount };
    }

    fn use(self: *Budget) void {
        if (self.remaining > 0) {
            self.t.@"前に進む"();
            self.remaining -= 1;
        }
    }
};`,
    generation: generation.objects,
  },
  zigChallengeII2OrientedStart: {
    title: 'init関数が決める向き',
    program: `pub fn main() void {
    const c = Compass.init(<0-5>, <1-5>);
    c.advance();
    c.t.@"左を向く"();
    c.advance();
    c.t.@"後に戻る"();
    c.advance();
}

const Compass = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Compass {
        const t = Turtle.init(x, y);
        t.@"右を向く"();
        t.@"前に進む"();
        return .{ .t = t };
    }

    fn advance(self: Compass) void {
        self.t.@"前に進む"();
        self.t.@"左を向く"();
    }
};`,
    generation: generation.objects,
  },
  zigChallengeII2IndependentCounters: {
    title: 'それぞれが持つ呼び出し回数',
    program: `pub fn main() void {
    var a = Counter.init(<0-3>);
    var b = Counter.init(<5-7>);
    a.tick();
    b.tick();
    a.tick();
    a.tick();
    b.t.@"右を向く"();
}

const Counter = struct {
    t: Turtle,
    count: i32,

    fn init(x: i32) Counter {
        return .{ .t = Turtle.init(x, <1-4>), .count = 0 };
    }

    fn tick(self: *Counter) void {
        self.count += 1;
        if (self.count == 2) {
            self.t.@"右を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.objects,
  },
  zigChallengeII2StoredPartner: {
    title: '渡された亀をフィールドに保存',
    program: `pub fn main() void {
    const t = Turtle.init(<1-5>, <1-4>);
    const p = Partner.init(t);
    t.@"前に進む"();
    p.corner();
    t.@"後に戻る"();
    p.corner();
    t.@"左を向く"();
    t.@"前に進む"();
}

const Partner = struct {
    partner: Turtle,

    fn init(source: Turtle) Partner {
        return .{ .partner = source };
    }

    fn corner(self: Partner) void {
        self.partner.@"右を向く"();
        self.partner.@"前に進む"();
        self.partner.@"左を向く"();
    }
};`,
    generation: generation.objects,
  },
  zigChallengeII2DelayedRequest: {
    title: '前の要求を次の呼び出しで使う',
    program: `pub fn main() void {
    var d = Delayed.init();
    d.request(1);
    d.t.@"右を向く"();
    d.request(0);
    d.t.@"右を向く"();
    d.request(2);
    d.request(0);
    d.t.@"左を向く"();
    d.t.@"前に進む"();
}

const Delayed = struct {
    t: Turtle,
    previous: i32,

    fn init() Delayed {
        return .{ .t = Turtle.init(<0-5>, <1-7>), .previous = 0 };
    }

    fn request(self: *Delayed, next: i32) void {
        if (self.previous > 0) {
            self.t.@"前に進む"();
        }
        self.previous = next;
    }
};`,
    generation: generation.objects,
  },
  zigChallengeII2PairedFields: {
    title: '進む回数と曲がる条件',
    program: `pub fn main() void {
    var s = Signal.init();
    s.act();
    s.turn = true;
    s.act();
    s.turn = false;
    s.act();
    s.t.@"後に戻る"();
}

const Signal = struct {
    t: Turtle,
    turn: bool,
    count: i32,

    fn init() Signal {
        return .{ .t = Turtle.init(<0-5>, <0-6>), .turn = false, .count = 0 };
    }

    fn act(self: *Signal) void {
        if (self.turn) {
            self.t.@"右を向く"();
        }
        self.t.@"前に進む"();
        self.count += 1;
    }
};`,
    generation: generation.objects,
  },
  zigChallengeII2ReplaceField: {
    title: '途中で亀のフィールドを交換',
    program: `pub fn main() void {
    const a = Turtle.init(<1-3>, <1-4>);
    const b = Turtle.init(<4-6>, <1-4>);
    var h = Holder.init(a);
    h.stroke();
    h.t = b;
    h.stroke();
    a.@"左を向く"();
    a.@"前に進む"();
    h.stroke();
}

const Holder = struct {
    t: Turtle,

    fn init(initial: Turtle) Holder {
        return .{ .t = initial };
    }

    fn stroke(self: Holder) void {
        self.t.@"前に進む"();
        self.t.@"右を向く"();
    }
};`,
    generation: generation.objects,
  },
  zigChallengeII2ComposedAction: {
    title: '二つのメソッドが同じ数を使う',
    program: `pub fn main() void {
    var p = PairAction.init();
    p.run();
    p.run();
    p.t.@"後に戻る"();
    p.t.@"左を向く"();
}

const PairAction = struct {
    t: Turtle,
    count: i32,

    fn init() PairAction {
        return .{ .t = Turtle.init(<0-5>, <0-5>), .count = 0 };
    }

    fn run(self: *PairAction) void {
        self.mark();
        self.choose();
    }

    fn mark(self: *PairAction) void {
        self.count += 1;
        self.t.@"前に進む"();
    }

    fn choose(self: *PairAction) void {
        if (self.count == 1) {
            self.t.@"右を向く"();
        } else {
            self.t.@"左を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
