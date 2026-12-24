import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigChangeSpeed: {
    title: 'メソッドで値を変えよう(1)',
    program: `pub fn main() void {
    var w = Walker.init(<0-7>, 0);
    w.forward();
    w.setSpeed(<1-4>);
    w.forward();
}

const Walker = struct {
    t: Turtle,
    speed: i32,

    fn init(x: i32, y: i32) Walker {
        return .{ .t = Turtle.init(x, y), .speed = 2 };
    }

    fn forward(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.speed) : (i += 1) {
            self.t.@"前に進む"();
        }
    }

    fn setSpeed(self: *Walker, speed: i32) void {
        self.speed = speed;
    }
};`,
  },
  zigGetSpeed: {
    title: 'メソッドで値を変えよう(2)',
    program: `pub fn main() void {
    var w = Walker.init(<0-4>, 0, 1);
    w.forward();
    w.forward();
    // どの変数からも届かなくなった亀は、盤面から消えることとする。
    w = Walker.init(<4-7>, 2, w.getSpeed() * 2);
    w.forward();
}

const Walker = struct {
    t: Turtle,
    speed: i32,

    fn init(x: i32, y: i32, speed: i32) Walker {
        return .{ .t = Turtle.init(x, y), .speed = speed };
    }

    fn getSpeed(self: *Walker) i32 {
        return self.speed;
    }

    fn forward(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.speed) : (i += 1) {
            self.t.@"前に進む"();
        }
    }
};`,
  },
  zigDrawSquare: {
    title: '関数に亀を渡そう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    drawSquare(t, 2);
    drawSquare(t, <3-5>);
}

fn drawSquare(t: Turtle, size: i32) void {
    for (0..4) |_| {
        var j: i32 = 0;
        while (j < size - 1) : (j += 1) {
            t.@"前に進む"();
        }
        t.@"右を向く"();
    }
}`,
  },
  zigDrawCurve: {
    title: '関数に亀を渡そう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    drawCurve(t, <1-4>);
}

fn drawCurve(t: Turtle, speed: i32) void {
    drawLine(t, speed);
    t.@"右を向く"();
    drawLine(t, speed);
}

fn drawLine(t: Turtle, speed: i32) void {
    var i: i32 = 0;
    while (i < speed) : (i += 1) {
        t.@"前に進む"();
    }
}`,
  },
  zigSquareMethod: {
    title: 'メソッドにまとめよう(1)',
    program: `pub fn main() void {
    var s = Square.init(<0-3>, <0-3>);
    s.draw(<2-4>);
    s.draw(3);
}

const Square = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Square {
        return .{ .t = Turtle.init(x, y) };
    }

    fn draw(self: *Square, size: i32) void {
        for (0..4) |_| {
            var j: i32 = 0;
            while (j < size - 1) : (j += 1) {
                self.t.@"前に進む"();
            }
            self.t.@"右を向く"();
        }
    }
};`,
  },
  zigCurveMethod: {
    title: 'メソッドにまとめよう(2)',
    program: `pub fn main() void {
    var c = Curve.init(<0-3>, <0-3>);
    c.draw(<1-4>);
}

const Curve = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Curve {
        return .{ .t = Turtle.init(x, y) };
    }

    fn draw(self: *Curve, speed: i32) void {
        self.drawLine(speed);
        self.t.@"右を向く"();
        self.drawLine(speed);
    }

    fn drawLine(self: *Curve, speed: i32) void {
        var i: i32 = 0;
        while (i < speed) : (i += 1) {
            self.t.@"前に進む"();
        }
    }
};`,
  },
  zigClampSpeed: {
    title: 'メソッドにまとめよう(3)',
    program: `pub fn main() void {
    var w = Walker.init(<0-7>, 0, <1-3>);
    w.forward();
    w.setSpeed(w.getSpeed() + 1);
    w.forward();
    w.setSpeed(-1);
    w.forward();
    w.setSpeed(9);
    w.backward();
}

const Walker = struct {
    t: Turtle,
    speed: i32,

    fn init(x: i32, y: i32, speed: i32) Walker {
        var w: Walker = .{ .t = Turtle.init(x, y), .speed = 0 };
        w.setSpeed(speed);
        return w;
    }

    fn getSpeed(self: *Walker) i32 {
        return self.speed;
    }

    fn setSpeed(self: *Walker, speed: i32) void {
        if (speed < 0) {
            self.speed = 0;
        } else if (3 < speed) {
            self.speed = 3;
        } else {
            self.speed = speed;
        }
    }

    fn forward(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.speed) : (i += 1) self.t.@"前に進む"();
    }

    fn backward(self: *Walker) void {
        var i: i32 = 0;
        while (i < self.speed) : (i += 1) self.t.@"後に戻る"();
    }
};`,
  },
  zigTeleport: {
    title: 'メソッドにまとめよう(4)',
    program: `pub fn main() void {
    var w = Walker.init(<1-7>, 3);
    w.forward();
    w.forward();
    w.teleport(0, <0-4>);
    w.forward();
    w.teleport(6, 6);
}

const Walker = struct {
    t: Turtle,

    fn init(x: i32, y: i32) Walker {
        return .{ .t = Turtle.init(x, y) };
    }

    fn forward(self: *Walker) void {
        self.t.@"前に進む"();
    }

    fn teleport(self: *Walker, x: i32, y: i32) void {
        // どの変数からも届かなくなった亀は、盤面から消えることとする。
        self.t = Turtle.init(x, y);
    }
};`,
  },
  zigOperation: {
    title: 'メソッドにまとめよう(5)',
    program: `pub fn main() void {
    var w = Walker.init(<0-6>, <0-4>);
    w.setOperation("FFRFR");
    w.operate();
    w.setOperation("ABC");
    w.operate();
}

const Walker = struct {
    t: Turtle,
    operation: []const u8,

    fn init(x: i32, y: i32) Walker {
        return .{ .t = Turtle.init(x, y), .operation = "F" };
    }

    fn setOperation(self: *Walker, operation: []const u8) void {
        self.operation = operation;
    }

    fn operate(self: *Walker) void {
        var i: usize = 0;
        while (i < self.operation.len) : (i += 1) {
            switch (self.operation[i]) {
                'F' => self.t.@"前に進む"(),
                'B' => self.t.@"後に戻る"(),
                'R' => self.t.@"右を向く"(),
                'L' => self.t.@"左を向く"(),
                else => {},
            }
        }
    }
};`,
  },
  zigChallengeII3RejectRequest: {
    title: '範囲外の設定を受け付けない',
    program: `pub fn main() void {
    var v = Vault.init(<0-6>, <0-6>);
    v.setAmount(2);
    v.use();
    v.setAmount(4);
    v.use();
    v.setAmount(0);
    v.use();
    v.use();
}

const Vault = struct {
    t: Turtle,
    amount: i32,

    fn init(x: i32, y: i32) Vault {
        return .{ .t = Turtle.init(x, y), .amount = 1 };
    }

    fn setAmount(self: *Vault, value: i32) void {
        if (value >= 0 and value <= 2) {
            self.amount = value;
        }
    }

    fn use(self: *Vault) void {
        if (self.amount == 2) {
            self.t.@"前に進む"();
        }
        self.t.@"右を向く"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII3SpendRequest: {
    title: '足りるときだけ使う残り回数',
    program: `pub fn main() void {
    var v = Vault.init(<1-6>, <0-5>, 3);
    v.spend(2);
    v.spend(2);
    v.spend(1);
    v.spend(1);
}

const Vault = struct {
    t: Turtle,
    left: i32,

    fn init(x: i32, y: i32, left: i32) Vault {
        return .{ .t = Turtle.init(x, y), .left = left };
    }

    fn spend(self: *Vault, requested: i32) void {
        if (requested <= self.left) {
            self.left -= requested;
            self.t.@"前に進む"();
        }
        self.t.@"右を向く"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII3ToggleMode: {
    title: 'メソッドで向きの設定を切り替える',
    program: `pub fn main() void {
    var v = Vault.init(<1-6>, <0-5>);
    v.move();
    v.toggle();
    v.move();
    v.move();
    v.toggle();
    v.move();
}

const Vault = struct {
    t: Turtle,
    right: bool,

    fn init(x: i32, y: i32) Vault {
        return .{ .t = Turtle.init(x, y), .right = true };
    }

    fn toggle(self: *Vault) void {
        self.right = !self.right;
    }

    fn move(self: *Vault) void {
        if (self.right) {
            self.t.@"右を向く"();
        } else {
            self.t.@"左を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII3ResetCounter: {
    title: '位置はそのままで回数だけ戻す',
    program: `pub fn main() void {
    var v = Vault.init(<0-5>, <1-7>);
    v.pulse();
    v.pulse();
    v.reset();
    v.pulse();
}

const Vault = struct {
    t: Turtle,
    count: i32,

    fn init(x: i32, y: i32) Vault {
        return .{ .t = Turtle.init(x, y), .count = 0 };
    }

    fn reset(self: *Vault) void {
        self.count = 0;
    }

    fn pulse(self: *Vault) void {
        self.count += 1;
        if (self.count == 1) {
            self.t.@"右を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII3SavedGetter: {
    title: '読み取った数と今の数',
    program: `pub fn main() void {
    var v = Vault.init(<2-5>, <0-3>);
    const saved = v.getCount();
    v.increase();
    v.choose(saved);
    const current = v.getCount();
    v.choose(current);
    v.increase();
    v.choose(saved);
}

const Vault = struct {
    t: Turtle,
    count: i32,

    fn init(x: i32, y: i32) Vault {
        return .{ .t = Turtle.init(x, y), .count = 1 };
    }

    fn getCount(self: *Vault) i32 {
        return self.count;
    }

    fn increase(self: *Vault) void {
        self.count += 1;
        self.t.@"前に進む"();
    }

    fn choose(self: *Vault, saved: i32) void {
        if (saved < self.count) {
            self.t.@"右を向く"();
        } else {
            self.t.@"左を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII3TransferCredit: {
    title: '取り出した値を別のメソッドへ渡す',
    program: `pub fn main() void {
    var v = Vault.init(<0-6>, <1-7>, 2);
    const taken = v.withdraw();
    v.mark();
    v.deposit(taken);
    v.mark();
    v.mark();
}

const Vault = struct {
    t: Turtle,
    credit: i32,

    fn init(x: i32, y: i32, credit: i32) Vault {
        return .{ .t = Turtle.init(x, y), .credit = credit };
    }

    fn withdraw(self: *Vault) i32 {
        const old = self.credit;
        self.credit = 0;
        return old;
    }

    fn deposit(self: *Vault, value: i32) void {
        self.credit += value;
    }

    fn mark(self: *Vault) void {
        if (self.credit > 1) {
            self.t.@"前に進む"();
        }
        self.t.@"右を向く"();
    }
};`,
    generation: generation.modifiers,
  },
  zigChallengeII3ConsumeOldValue: {
    title: '古い値を返してから更新する',
    program: `pub fn main() void {
    var v = Vault.init(<0-5>, <1-7>);
    const first = v.take();
    v.mark(first);
    const second = v.take();
    v.mark(second);
    v.mark(second + 1);
}

const Vault = struct {
    t: Turtle,
    next: i32,

    fn init(x: i32, y: i32) Vault {
        return .{ .t = Turtle.init(x, y), .next = 1 };
    }

    fn take(self: *Vault) i32 {
        const old = self.next;
        self.next += 1;
        return old;
    }

    fn mark(self: *Vault, value: i32) void {
        if (value == self.next) {
            self.t.@"左を向く"();
        } else {
            self.t.@"右を向く"();
        }
        self.t.@"前に進む"();
    }
};`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
