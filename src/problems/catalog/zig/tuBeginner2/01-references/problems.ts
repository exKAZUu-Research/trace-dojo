import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigMultiTurtle1: {
    title: '複数の亀を使おう(1)',
    program: `pub fn main() void {
    const t1 = Turtle.init(<0-3>, <0-3>);
    t1.@"前に進む"();
    t1.@"右を向く"();
    const t2 = Turtle.init(<4-7>, <3-6>);
    t2.@"前に進む"();
    t2.@"左を向く"();
    t2.@"前に進む"();
}`,
  },
  zigMultiTurtle2: {
    title: '複数の亀を使おう(2)',
    program: `pub fn main() void {
    const t1 = Turtle.init(0, <4-7>);
    const t2 = Turtle.init(<3-5>, 0);
    t1.@"右を向く"();
    for (0..<3-5>) |i| {
        t1.@"前に進む"();
        t2.@"前に進む"();
        if (i % 2 == 0) {
            t1.@"右を向く"();
            t2.@"右を向く"();
        } else {
            t1.@"左を向く"();
            t2.@"左を向く"();
        }
    }
}`,
  },
  zigMultiTurtle3: {
    title: '複数の亀を使おう(3)',
    program: `pub fn main() void {
    const t1 = Turtle.init(<0-2>, 3);
    const t2 = Turtle.init(<4-7>, 3);
    t1.@"右を向く"();
    while (t1.@"前に進めるか"()) {
        t1.@"前に進む"();
    }
    t1.@"左を向く"();
    t1.@"前に進む"();
    t2.@"前に進む"();
}`,
  },
  zigMultiTurtle4: {
    title: '複数の亀を使おう(4)',
    program: `pub fn main() void {
    const turtles = [_]Turtle{ Turtle.init(<0-2>, 0), Turtle.init(3, <0-2>), Turtle.init(5, 0) };
    for (0..<2-4>) |_| {
        for (turtles, 0..) |t, j| {
            walk(t, j);
        }
    }
}

fn walk(t: Turtle, n: usize) void { // atomic
    for (0..n) |_| {
        t.@"前に進む"();
    }
}`,
  },
  zigMultiTurtle5: {
    title: '複数の亀を使おう(5)',
    program: `pub fn main() void {
    const t = Turtle.init(<1-5>, <0-3>);
    const u = t;
    u.@"右を向く"();
    t.@"前に進む"();
    u.@"左を向く"();
    u.@"前に進む"();
    t.@"前に進む"();
}`,
  },
  zigCleanup1: {
    title: '亀の片付け(1)',
    program: `pub fn main() void {
    var t = Turtle.init(<0-3>, <0-3>);
    t.@"前に進む"();
    t.@"右を向く"();
    const t2 = Turtle.init(<4-7>, <4-6>);
    t2.@"前に進む"();
    // どの変数からも届かなくなった亀は、盤面から消えることとする。
    t = t2;
    t.@"後に戻る"();
}`,
  },
  zigCleanup2: {
    title: '亀の片付け(2)',
    program: `pub fn main() void {
    const t1 = Turtle.init(1, <0-2>);
    var t2 = Turtle.init(3, <2-4>);
    var t3 = Turtle.init(5, <4-6>);
    t1.@"前に進む"();
    t2.@"前に進む"();
    t3.@"後に戻る"();
    // どの変数からも届かなくなった亀は、盤面から消えることとする。
    t2 = t1;
    t3 = t2;
    t3.@"前に進む"();
    t2.@"右を向く"();
    t1.@"前に進む"();
}`,
  },
  zigCleanup3: {
    title: '亀の片付け(3)',
    program: `pub fn main() void {
    drawLine(<0-3>, 1, 4);
    drawLine(<3-5>, 5, 3);
    const t = Turtle.init(<0-3>, <2-4>);
    t.@"前に進む"();
}

fn drawLine(x: i32, y: i32, length: i32) void {
    const t = Turtle.init(x, y);
    t.@"右を向く"();
    var i: i32 = 1;
    while (i < length) : (i += 1) {
        t.@"前に進む"();
    }
    // 関数が終わると変数 t はなくなり、亀も消えることとする。
}`,
  },
  zigCleanup4: {
    title: '亀の片付け(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-3>, <0-3>);
    {
        const helper = Turtle.init(<4-7>, <4-7>);
        defer helper.remove();
        helper.@"後に戻る"();
        t.@"前に進む"();
    }
    t.@"右を向く"();
    t.@"前に進む"();
}`,
  },
  zigCleanup5: {
    title: '亀の片付け(5)',
    program: `pub fn main() void {
    var turtles = [_]?Turtle{ Turtle.init(<0-2>, 0), Turtle.init(2, 0), Turtle.init(4, <0-2>) };
    for (0..<1-3>) |i| {
        // null は何も持っていないことを示す値。届かなくなった亀は消えることとする。
        turtles[i] = null;
        for (turtles) |slot| {
            if (slot) |t| {
                t.@"前に進む"();
            }
        }
    }
}`,
  },
  zigChallengeII1SharedHeading: {
    title: '同じ亀を指す二つの名前',
    program: `pub fn main() void {
    const first = Turtle.init(<1-3>, <1-3>);
    const alias = first;
    const other = Turtle.init(5, <1-4>);
    first.@"前に進む"();
    alias.@"右を向く"();
    first.@"前に進む"();
    other.@"左を向く"();
    other.@"前に進む"();
    alias.@"後に戻る"();
    first.@"左を向く"();
    alias.@"前に進む"();
    other.@"後に戻る"();
}`,
    generation: generation.arrays,
  },
  zigChallengeII1SwapHandles: {
    title: '名前を交換した後の進路',
    program: `pub fn main() void {
    var left = Turtle.init(<1-3>, <1-4>);
    var right = Turtle.init(<4-6>, <1-4>);
    left.@"右を向く"();
    right.@"左を向く"();
    const saved = left;
    left = right;
    right = saved;
    left.@"前に進む"();
    right.@"後に戻る"();
    left.@"右を向く"();
    right.@"左を向く"();
    left.@"前に進む"();
    right.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeII1RowAlias: {
    title: '配列の中の亀と別名',
    program: `pub fn main() void {
    const a = Turtle.init(<1-3>, <1-3>);
    const b = Turtle.init(<5-7>, <1-3>);
    const pair = [_]Turtle{ a, b };
    const selected = pair[1];
    selected.@"左を向く"();
    pair[1].@"前に進む"();
    pair[0].@"前に進む"();
    selected.@"右を向く"();
    pair[1].@"前に進む"();
    a.@"右を向く"();
    a.@"前に進む"();
    b.@"後に戻る"();
}`,
    generation: generation.arrays,
  },
  zigChallengeII1ReplaceSlot: {
    title: '入れ替えた要素と残った別名',
    program: `pub fn main() void {
    const old = Turtle.init(<1-3>, <1-3>);
    const replacement = Turtle.init(<5-7>, <1-3>);
    var slots = [_]Turtle{ old, replacement };
    const held = slots[0];
    slots[0] = replacement;
    held.@"前に進む"();
    slots[0].@"左を向く"();
    slots[0].@"前に進む"();
    held.@"右を向く"();
    old.@"前に進む"();
    replacement.@"右を向く"();
    slots[1].@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeII1DetachAlias: {
    title: '別名の付け替え',
    program: `pub fn main() void {
    const first = Turtle.init(<1-3>, <1-4>);
    const second = Turtle.init(<4-6>, <1-4>);
    var active = first;
    active.@"前に進む"();
    active.@"右を向く"();
    active = second;
    active.@"左を向く"();
    active.@"前に進む"();
    first.@"後に戻る"();
    second.@"右を向く"();
    active.@"前に進む"();
    first.@"左を向く"();
}`,
    generation: generation.arrays,
  },
  zigChallengeII1RepeatedEntry: {
    title: '同じ亀が二つの要素にある',
    program: `pub fn main() void {
    const shared = Turtle.init(<1-3>, <1-3>);
    const separate = Turtle.init(<5-7>, <1-3>);
    const turns = [_]Turtle{ shared, shared, separate };
    turns[0].@"右を向く"();
    turns[1].@"右を向く"();
    shared.@"前に進む"();
    turns[2].@"左を向く"();
    separate.@"前に進む"();
    turns[0].@"左を向く"();
    shared.@"前に進む"();
    separate.@"右を向く"();
    separate.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeII1PassReference: {
    title: '関数へ渡した亀',
    program: `pub fn main() void {
    const a = Turtle.init(<1-3>, <1-3>);
    const b = Turtle.init(<5-7>, <2-4>);
    draw(a);
    b.@"左を向く"();
    draw(b);
    a.@"後に戻る"();
    b.@"右を向く"();
    a.@"左を向く"();
    a.@"前に進む"();
}

fn draw(t: Turtle) void {
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.arrays,
  },
  zigChallengeII1KeepOriginal: {
    title: '元の亀を残して新しい亀へ',
    program: `pub fn main() void {
    var current = Turtle.init(<1-3>, <1-3>);
    const original = current;
    current.@"前に進む"();
    current = Turtle.init(<5-7>, <1-3>);
    current.@"左を向く"();
    current.@"前に進む"();
    original.@"右を向く"();
    original.@"前に進む"();
    current.@"右を向く"();
    current.@"前に進む"();
    original.@"左を向く"();
    original.@"前に進む"();
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
