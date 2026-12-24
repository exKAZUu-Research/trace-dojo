import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustBreak1: {
    title: 'break文を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-7>, <0-4>);
    loop {
        if !t.前に進めるか() {
            break;
        }
        t.前に進む();
    }
}`,
  },
  rustBreak2: {
    title: 'break文を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<2-5>, <2-4>);
    loop {
        if !t.前に進めるか() {
            break;
        }
        t.前に進む();
        t.右を向く();
        if !t.前に進めるか() {
            break;
        }
        t.前に進む();
        t.左を向く();
    }
}`,
  },
  rustBreak4: {
    title: 'break文を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<3-5>, <3-5>);
    for _ in 0..<2-4> {
        loop {
            if !t.前に進めるか() {
                break;
            }
            t.前に進む();
        }
        t.左を向く();
    }
}`,
  },
  rustBreakValue: {
    title: 'break文を使おう(4)',
    program: `fn main() {
    let mut n = <1-4>;
    let x = loop {
        n *= 2;
        if n > 6 {
            break n - 6;
        }
    };
    let mut t = Turtle::new(x, <0-6>);
    t.前に進む();
    t.左を向く();
}`,
  },
  rustBreakLabel: {
    title: 'break文を使おう(5)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-3>);
    'outer: for i in 0..4 {
        for j in 0..3 {
            if i + j == <3-5> {
                break 'outer;
            }
            t.前に進む();
        }
        t.右を向く();
    }
}`,
  },
  rustContinue1: {
    title: 'continue文を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-7>, <0-3>);
    for i in 0..<3-5> {
        if i == 0 {
            continue;
        }
        t.前に進む();
    }
}`,
  },
  rustContinue2: {
    title: 'continue文を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <1-5>);
    for i in 0..<4-7> {
        if i % <2-4> == 1 {
            t.右を向く();
            continue;
        }
        t.前に進む();
    }
}`,
  },
  rustContinue3: {
    title: 'continue文を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<2-5>, <0-3>);
    for i in 0..2 {
        for j in i * 4..8 {
            if j % 4 == 1 {
                t.右を向く();
                continue;
            } else if j % 4 == 3 {
                t.左を向く();
                continue;
            }
            t.前に進む();
        }
        t.左を向く();
    }
}`,
  },
  rustContinue4: {
    title: 'continue文を使おう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-3>);
    for i in 0..3 {
        for j in i..6 {
            if j % 2 == 0 {
                t.右を向く();
                continue;
            }
            if t.前に進めるか() {
                t.前に進む();
            }
        }
        t.左を向く();
    }
}`,
  },
  rustChallengeI6ThresholdBreak: {
    title: '合計が届いたら終了',
    program: `fn main() {
    let mut sum = 0;
    for i in <1-4>..6 {
        sum += i;
        if sum >= 3 {
            break;
        }
    }
    let mut t = Turtle::new(sum, <0-6>);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.jumps,
  },
  rustChallengeI6BreakBeforeAction: {
    title: '進む前に終了',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    for i in 0..5 {
        if i == <2-5> {
            break;
        }
        t.前に進む();
    }
    t.右を向く();
    t.前に進む();
    t.左を向く();
}`,
    generation: generation.jumps,
  },
  rustChallengeI6InnerBreak: {
    title: '内側だけを抜ける',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <2-6>);
    for i in 0..=<1-3> {
        for j in 0..3 {
            t.前に進む();
            if j == i {
                break;
            }
        }
        t.右を向く();
    }
}`,
    generation: generation.jumps,
  },
  rustChallengeI6SkippedSum: {
    title: '加えない回',
    program: `fn main() {
    let mut sum = 0;
    for i in 1..4 {
        if i == <1-4> {
            continue;
        }
        sum += i;
    }
    let mut t = Turtle::new(sum, <0-6>);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.jumps,
  },
  rustChallengeI6ProgressBeforeContinue: {
    title: '先に減らして次へ',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    let mut remaining = <3-5>;
    while remaining > 0 {
        remaining -= 1;
        if remaining == 2 {
            continue;
        }
        t.前に進む();
    }
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.jumps,
  },
  rustChallengeI6SkipThenStop: {
    title: '飛ばしてから止める',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    for i in 0..6 {
        if i == 1 {
            continue;
        }
        if i == <3-5> {
            break;
        }
        t.前に進む();
    }
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.jumps,
  },
  rustChallengeI6GuardedExit: {
    title: '確かめてから終了',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <4-6>);
    for _ in 0..4 {
        if !t.前に進めるか() {
            t.右を向く();
            break;
        }
        t.前に進む();
    }
    t.前に進む();
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.jumps,
  },
  rustChallengeI6OuterContinue: {
    title: '外側の次の回へ',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <2-6>);
    'outer: for i in 1..=3 {
        for j in 0..3 {
            if j == i {
                t.右を向く();
                continue 'outer;
            }
            t.前に進む();
        }
        t.左を向く();
    }
}`,
    generation: generation.jumps,
  },
  rustChallengeI6MatchBreak: {
    title: 'matchの中のbreak',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-5>);
    for i in 0..6 {
        match i {
            0 => t.右を向く(),
            <2-5> => break,
            _ => t.前に進む(),
        }
    }
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.jumps,
  },
} as const satisfies Record<string, Problem>;
