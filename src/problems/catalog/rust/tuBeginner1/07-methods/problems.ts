import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustMethod1: {
    title: '関数を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-5>);
    二歩前に進める(&mut t);
    t.右を向く();
    三歩前に進める(&mut t);
}

fn 二歩前に進める(t: &mut Turtle) {
    t.前に進む();
    t.前に進む();
}

fn 三歩前に進める(t: &mut Turtle) {
    t.前に進む();
    t.前に進む();
    t.前に進む();
}`,
  },
  rustMethod3: {
    title: '関数を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-3>);
    n歩前に進める(&mut t, <3-5>);
    t.右を向く();
    n歩前に進める(&mut t, 2);
}

fn n歩前に進める(t: &mut Turtle, n: i32) {
    for _ in 0..n {
        t.前に進む();
    }
}`,
  },
  rustMethod4: {
    title: '関数を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-5>);
    二歩前に進める(&mut t);
    t.右を向く();
    四歩前に進める(&mut t);
}

fn 二歩前に進める(t: &mut Turtle) {
    t.前に進む();
    t.前に進む();
}

fn 四歩前に進める(t: &mut Turtle) {
    二歩前に進める(t);
    二歩前に進める(t);
}`,
  },
  rustReturn1: {
    title: '戻り値を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-7>, 0);
    let x = 二倍する(<1-4>);
    n歩前に進める(&mut t, x);
}

fn n歩前に進める(t: &mut Turtle, n: i32) {
    for _ in 0..n {
        t.前に進む();
    }
}

fn 二倍する(a: i32) -> i32 {
    a * 2
}`,
  },
  rustReturn2: {
    title: '戻り値を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(0, <0-3>);
    let mut x = 二倍する(<1-3>);
    n歩前に進める(&mut t, x);
    t.右を向く();
    x = 二倍する(x - 1);
    n歩前に進める(&mut t, x);
}

fn n歩前に進める(t: &mut Turtle, n: i32) {
    for _ in 0..n {
        t.前に進む();
    }
}

fn 二倍する(a: i32) -> i32 {
    a * 2
}`,
  },
  rustReturn3: {
    title: '戻り値を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-7>, 0);
    n歩前に進める(&mut t, 加算する(1, <1-3>));
    n歩前に進める(&mut t, 加算する(1, <1-3>));
}

fn n歩前に進める(t: &mut Turtle, n: i32) {
    for _ in 0..n {
        t.前に進む();
    }
}

fn 加算する(a: i32, b: i32) -> i32 {
    a + b
}`,
  },
  rustReturnEarly: {
    title: '戻り値を使おう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-4>);
    for i in 0..<2-4> {
        n歩前に進める(&mut t, 歩数を決める(i));
        t.右を向く();
    }
}

fn n歩前に進める(t: &mut Turtle, n: i32) {
    for _ in 0..n {
        t.前に進む();
    }
}

fn 歩数を決める(i: i32) -> i32 {
    if i == 0 {
        return 3;
    }
    i
}`,
  },
  rustReturn4: {
    title: '戻り値を使おう(5)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-3>);
    for i in 0..<2-5> {
        if 偶数か(i) {
            t.右を向く();
            二歩前に進める(&mut t);
        } else {
            二歩前に進める(&mut t);
            t.右を向く();
            t.右を向く();
        }
    }
}

fn 二歩前に進める(t: &mut Turtle) {
    t.前に進む();
    t.前に進む();
}

fn 偶数か(a: i32) -> bool {
    a % 2 == 0
}`,
  },
  rustChallengeI7ValueSnapshot: {
    title: '引数に渡した値',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-2>);
    let n = <1-3>;
    advance(&mut t, n);
    for _ in 0..n {
        t.後に戻る();
    }
    t.右を向く();
    t.前に進む();
}

fn advance(t: &mut Turtle, mut n: i32) {
    n += 1;
    for _ in 0..n {
        t.前に進む();
    }
}`,
    generation: generation.methods,
  },
  rustChallengeI7ReturnedBudget: {
    title: '返された残り',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-6>);
    let remaining = consume(&mut t, <3-6>);
    t.右を向く();
    for _ in 0..remaining {
        t.前に進む();
    }
}

fn consume(t: &mut Turtle, budget: i32) -> i32 {
    t.前に進む();
    budget - 1
}`,
    generation: generation.methods,
  },
  rustChallengeI7EarlyReturnGuard: {
    title: 'すぐ戻る呼び出し',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-5>);
    guarded(&mut t, 0);
    t.右を向く();
    guarded(&mut t, <2-4>);
    t.左を向く();
    t.前に進む();
}

fn guarded(t: &mut Turtle, steps: i32) {
    if steps == 0 {
        return;
    }
    for _ in 0..steps {
        t.前に進む();
    }
}`,
    generation: generation.methods,
  },
  rustChallengeI7ArgumentOrder: {
    title: '二つの引数の順番',
    program: `fn main() {
    let x = difference(<5-8>, 2);
    let y = difference(x, 1);
    let mut t = Turtle::new(x, y);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}

fn difference(left: i32, right: i32) -> i32 {
    left - right
}`,
    generation: generation.methods,
  },
  rustChallengeI7NestedComposition: {
    title: '戻り値を次の呼び出しへ',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-2>);
    travel(&mut t, <3-6>);
    t.右を向く();
    t.前に進む();
}

fn travel(t: &mut Turtle, request: i32) {
    let count = reduce(request);
    for _ in 0..count {
        t.前に進む();
    }
}

fn reduce(n: i32) -> i32 {
    n - 1
}`,
    generation: generation.methods,
  },
  rustChallengeI7LocalShadow: {
    title: '同じ名前の別の変数',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    let count = <1-4>;
    local_walk(&mut t);
    t.右を向く();
    for _ in 0..count {
        t.前に進む();
    }
}

fn local_walk(t: &mut Turtle) {
    let count = 2;
    for _ in 0..count {
        t.前に進む();
    }
}`,
    generation: generation.methods,
  },
  rustChallengeI7BranchResult: {
    title: '分岐の値を返す',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <1-6>);
    for i in 0..3 {
        for _ in 0..larger(i, 1) {
            t.前に進む();
        }
        t.右を向く();
    }
    t.前に進む();
}

fn larger(a: i32, b: i32) -> i32 {
    if a > b {
        a
    } else {
        b
    }
}`,
    generation: generation.methods,
  },
} as const satisfies Record<string, Problem>;
