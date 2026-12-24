import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigSquare1: {
    title: '図形を描こう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-6>, <0-6>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
  },
  zigSquare2: {
    title: '図形を描こう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<1-7>, <0-6>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
  },
  zigSquare3: {
    title: '図形を描こう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-5>);
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
}`,
  },
  zigVariable1: {
    title: '変数を使おう(1)',
    program: `pub fn main() void {
    const x: i32 = <0-6>;
    const t = Turtle.init(x, <0-6>);
    t.@"前に進む"();
}`,
  },
  zigVariable2: {
    title: '変数を使おう(2)',
    program: `pub fn main() void {
    var y: i32 = <2-7>;
    y = y - 1;
    const t = Turtle.init(<1-7>, y);
    t.@"右を向く"();
    t.@"後に戻る"();
}`,
  },
  zigVariable3: {
    title: '変数を使おう(3)',
    program: `pub fn main() void {
    var x: i32 = <0-4>;
    x = x + 1;
    const y: i32 = x + 1;
    const t = Turtle.init(x, y);
    t.@"前に進む"();
}`,
  },
  zigVariable4: {
    title: '変数を使おう(4)',
    program: `pub fn main() void {
    var x: u32 = <1-6>;
    x -= 1;
    var y: u32 = x * 2;
    y /= 3;
    const t = Turtle.init(x + 1, y + 1);
    t.@"左を向く"();
    t.@"前に進む"();
}`,
  },
  zigVariable5: {
    title: '変数を使おう(5)',
    program: `pub fn main() void {
    var x: u32 = <0-3>;
    const y: u32 = (x * 2) + 1;
    const z: u32 = (y * 2) + (x / 2);
    x = z / 3;
    const t = Turtle.init(x, y);
    t.@"前に進む"();
}`,
  },
  zigVariable6: {
    title: '変数を使おう(6)',
    program: `pub fn main() void {
    var x: u32 = <0-4>;
    var y: u32 = (x * 4) + 3;
    const z: u32 = (y * 3) - (x * 2);
    x = ((z / 5) + x) % 7;
    y = ((x * 2) + y) % 7;
    const t = Turtle.init(x, y);
    t.@"前に進む"();
}`,
  },
  zigChallengeI2SnapshotCoordinates: {
    title: '写してから変える座標',
    program: `pub fn main() void {
    var x: i32 = <0-4>;
    const y: i32 = x;
    x += 2;
    const t = Turtle.init(x, y);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"後に戻る"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.variables,
  },
  zigChallengeI2CoordinateExchange: {
    title: '座標を入れ替える',
    program: `pub fn main() void {
    var x: i32 = <1-4>;
    var y: i32 = <4-7>;
    const saved: i32 = x;
    x = y;
    y = saved;
    const t = Turtle.init(x, y);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.variables,
  },
  zigChallengeI2RemainderSplit: {
    title: '商と余りの座標',
    program: `pub fn main() void {
    var total: u32 = <9-18>;
    const x: u32 = total / 3;
    const y: u32 = total % 3;
    total -= x;
    const t = Turtle.init(x, y);
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
}`,
    generation: generation.variables,
  },
  zigChallengeI2ConstructionSnapshot: {
    title: '作った後の座標',
    program: `pub fn main() void {
    var x: i32 = <0-4>;
    var y: i32 = <0-4>;
    const t = Turtle.init(x, y);
    x += 2;
    y = x;
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.variables,
  },
  zigChallengeI2DependencyDiamond: {
    title: '合流する計算',
    program: `pub fn main() void {
    const base: u32 = <2-6>;
    const left: u32 = base + 1;
    const right: u32 = base * 2;
    const x: u32 = right - left;
    const y: u32 = right / base;
    const t = Turtle.init(x, y);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"後に戻る"();
}`,
    generation: generation.variables,
  },
  zigChallengeI2SequentialAssignment: {
    title: '順に代入する座標',
    program: `pub fn main() void {
    var x: i32 = 0;
    var y: i32 = <2-6>;
    x = y - 1;
    y = x + 2;
    const t = Turtle.init(x, y);
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"後に戻る"();
}`,
    generation: generation.variables,
  },
  zigChallengeI2CompoundDependency: {
    title: '更新した値を使う',
    program: `pub fn main() void {
    var x: i32 = <0-3>;
    var y: i32 = <5-7>;
    x += 2;
    y -= x;
    x -= 1;
    const t = Turtle.init(x, y);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
}`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
