import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustDoubleLoop1: {
    title: '二重ループ(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    for _ in 0..<2-4> {
        for _ in 0..<2-4> {
            t.前に進む();
        }
        t.右を向く();
    }
}`,
  },
  rustDoubleLoop3: {
    title: '二重ループ(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, 0);
    for i in (1..=<3-5>).rev() {
        for _ in 0..i {
            t.前に進む();
        }
        t.右を向く();
    }
}`,
  },
  rustDoubleLoop4: {
    title: '二重ループ(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-3>);
    for i in (1..4).rev() {
        let mut j = i;
        while j >= 0 {
            t.前に進む();
            j -= 1;
        }
        t.右を向く();
    }
}`,
  },
  rustDoubleLoop5: {
    title: '二重ループ(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-2>, 0);
    for i in 0..<2-4> {
        for _ in 0..=i {
            t.前に進む();
        }
        t.右を向く();
        for _ in 0..i {
            t.前に進む();
        }
        t.左を向く();
    }
}`,
  },
  rustIf1: {
    title: 'if文を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    for i in 0..<7-10> {
        t.前に進む();
        if i % 3 == 2 {
            t.右を向く();
        }
    }
}`,
  },
  rustIf3: {
    title: 'if文を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    for i in 0..<3-6> {
        t.前に進む();
        if i % 2 == 0 {
            t.右を向く();
        } else {
            t.左を向く();
        }
    }
}`,
  },
  rustIfValue: {
    title: 'if文を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-4>);
    for i in 0..<2-4> {
        let n = if i % 2 == 0 { 1 } else { 2 };
        for _ in 0..n {
            t.前に進む();
        }
        t.右を向く();
    }
}`,
  },
  rustIf5: {
    title: 'if文を使おう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-5>);
    for _ in 0..2 {
        for j in 0..<2-4> {
            if j % 2 == 0 {
                t.前に進む();
            } else {
                t.右を向く();
            }
        }
        t.前に進む();
        t.左を向く();
    }
}`,
  },
  rustChallengeI4DependentStart: {
    title: '外側から始まる番号',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-3>);
    for i in 0..=1 {
        for _ in i..<2-4> {
            t.前に進む();
        }
        t.右を向く();
    }
    t.後に戻る();
}`,
    generation: generation.branches,
  },
  rustChallengeI4GridAccumulator: {
    title: '二重ループの合計',
    program: `fn main() {
    let mut sum = 0;
    for i in 0..<2-4> {
        for j in 0..2 {
            sum += i + j;
        }
    }
    let mut t = Turtle::new(sum / 2, <0-6>);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.branches,
  },
  rustChallengeI4UpdatedCondition: {
    title: '更新してから判定',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-7>);
    let mut n = 0;
    for _ in 0..<3-5> {
        n += 1;
        if n < 2 {
            t.右を向く();
        } else {
            t.前に進む();
        }
    }
}`,
    generation: generation.branches,
  },
  rustChallengeI4IndependentConditions: {
    title: '二つの判定',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-7>);
    let mut state = 0;
    for _ in 0..<2-4> {
        if state == 0 {
            state = 1;
            t.右を向く();
        }
        if state == 1 {
            t.前に進む();
        }
    }
}`,
    generation: generation.branches,
  },
  rustChallengeI4NestedConditions: {
    title: '内側まで進む判定',
    program: `fn main() {
    let mut t = Turtle::new(<0-2>, <0-6>);
    for i in 0..<3-5> {
        if i > 0 {
            if i == 1 {
                t.右を向く();
            } else {
                t.前に進む();
            }
        }
        t.前に進む();
    }
}`,
    generation: generation.branches,
  },
  rustChallengeI4BranchAssignment: {
    title: '分岐で変わる値',
    program: `fn main() {
    let mut x = <1-5>;
    for i in 0..=1 {
        if i == 0 {
            x += 2;
        } else {
            x -= 1;
        }
    }
    let mut t = Turtle::new(x, <0-6>);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.branches,
  },
  rustChallengeI4LaggedState: {
    title: '一つ前の値で判定',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-6>);
    let mut previous = 0;
    for i in 1..<4-6> {
        if previous == 1 {
            t.右を向く();
        } else {
            t.前に進む();
        }
        previous = i;
    }
}`,
    generation: generation.branches,
  },
} as const satisfies Record<string, Problem>;
