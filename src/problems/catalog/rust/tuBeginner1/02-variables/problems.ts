import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustSquare2: {
    title: '図形を描こう(1)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-6>, <0-6>);
    亀.前に進む();
    亀.右を向く();
    亀.前に進む();
    亀.右を向く();
    亀.前に進む();
}`,
  },
  rustSquare3: {
    title: '図形を描こう(2)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<1-6>, <0-6>);
    亀.前に進む();
    亀.左を向く();
    亀.前に進む();
    亀.左を向く();
    亀.前に進む();
    亀.左を向く();
    亀.前に進む();
}`,
  },
  rustVariable: {
    title: '変数を使おう(1)',
    program: `fn main() {
    let x = <0-7>;
    let mut 亀 = Turtle::new(x, <0-6>);
    亀.前に進む();
}`,
  },
  rustVariable2: {
    title: '変数を使おう(2)',
    program: `fn main() {
    let mut a = <2-7>;
    a = a - 1;
    let mut 亀 = Turtle::new(<0-7>, a);
    亀.前に進む();
}`,
  },
  rustVariable3: {
    title: '変数を使おう(3)',
    program: `fn main() {
    let x = <0-4>;
    let x = x + 1;
    let y = x + 1;
    let mut 亀 = Turtle::new(x, y);
    亀.前に進む();
}`,
  },
  rustVariable5: {
    title: '変数を使おう(4)',
    program: `fn main() {
    let mut x = <1-6>;
    x -= 1;
    let mut y = x * 2;
    y /= 3;
    let mut 亀 = Turtle::new(x + 1, y + 1);
    亀.前に進む();
}`,
  },
  rustVariable7: {
    title: '変数を使おう(5)',
    program: `fn main() {
    let mut x = <0-3>;
    let y = (x * 2) + 1;
    let z = (y * 2) + (x / 2);
    x = z / 3;
    let mut 亀 = Turtle::new(x, y);
    亀.前に進む();
}`,
  },
  rustVariable9: {
    title: '変数を使おう(6)',
    program: `fn main() {
    let mut x = <0-3>;
    let mut y = (x * 4) + 3;
    let z = (y * 3) - (x * 2);
    x = ((z / 5) + x) % 7;
    y = ((x * 2) + y) % 7;
    let mut 亀 = Turtle::new(x, y);
    亀.前に進む();
}`,
  },
  rustChallengeI2SnapshotCoordinates: {
    title: '写してから変える座標',
    program: `fn main() {
    let mut x = <1-4>;
    let y = x;
    x += 2;
    let mut t = Turtle::new(x, y);
    t.前に進む();
    t.左を向く();
    t.前に進む();
    t.後に戻る();
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.variables,
  },
  rustChallengeI2CoordinateExchange: {
    title: '座標を入れ替える',
    program: `fn main() {
    let mut x = <1-4>;
    let mut y = <4-7>;
    let saved = x;
    x = y;
    y = saved;
    let mut t = Turtle::new(x, y);
    t.前に進む();
    t.左を向く();
    t.前に進む();
    t.前に進む();
}`,
    generation: generation.variables,
  },
  rustChallengeI2RemainderSplit: {
    title: '商と余りの座標',
    program: `fn main() {
    let total = <6-15>;
    let x = total / 3;
    let y = total % 3;
    let mut t = Turtle::new(x, y);
    t.左を向く();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.前に進む();
}`,
    generation: generation.variables,
  },
  rustChallengeI2DependencyDiamond: {
    title: '合流する計算',
    program: `fn main() {
    let base = <2-6>;
    let left = base + 1;
    let right = base * 2;
    let x = right - left;
    let y = right / 2;
    let mut t = Turtle::new(x, y);
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.後に戻る();
}`,
    generation: generation.variables,
  },
  rustChallengeI2DivisionTiming: {
    title: '割る順番',
    program: `fn main() {
    let n = <3-8>;
    let mut x = n / 2;
    x += 1;
    let y = (n + 1) / 2;
    let mut t = Turtle::new(x, y);
    t.左を向く();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.後に戻る();
}`,
    generation: generation.variables,
  },
  rustChallengeI2CompoundDependency: {
    title: '更新した値を使う',
    program: `fn main() {
    let mut x = <1-4>;
    let mut y = 6;
    x += 1;
    y -= x;
    x -= 1;
    let mut t = Turtle::new(x, y);
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.前に進む();
}`,
    generation: generation.variables,
  },
  rustChallengeI2BlockShadow: {
    title: 'ブロックの中だけの変数',
    program: `fn main() {
    let x = <2-6>;
    let y = {
        let x = x * 2;
        x - 1
    };
    let mut t = Turtle::new(y - x, x);
    t.右を向く();
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.variables,
  },
} as const satisfies Record<string, Problem>;
