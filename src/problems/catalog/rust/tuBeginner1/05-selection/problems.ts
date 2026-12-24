import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustElseIf1: {
    title: 'else if文を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-5>);
    for i in 0..<4-7> {
        if i < 2 {
            t.前に進む();
        } else if i == 2 {
            t.左を向く();
        } else {
            t.後に戻る();
        }
    }
}`,
  },
  rustElseIf5: {
    title: 'else if文を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-3>);
    for i in 0..<5-9> {
        if i % 5 == 1 {
            t.右を向く();
        } else if i % 5 == 3 {
            t.左を向く();
        } else {
            t.前に進む();
        }
    }
}`,
  },
  rustElseIfValue: {
    title: 'else if文を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <1-4>);
    for i in 0..<3-5> {
        let n = if i == 0 {
            3
        } else if i == 1 {
            2
        } else {
            1
        };
        for _ in 0..n {
            t.前に進む();
        }
        t.右を向く();
    }
}`,
  },
  rustSwitch1: {
    title: 'match式を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-5>);
    for i in 0..<4-7> {
        match i {
            0 | 1 => t.前に進む(),
            2 => t.左を向く(),
            _ => t.後に戻る(),
        }
    }
}`,
  },
  rustSwitch2: {
    title: 'match式を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-3>);
    for i in 0..<4-9> {
        match i % 4 {
            1 => t.右を向く(),
            3 => t.左を向く(),
            _ => t.前に進む(),
        }
    }
}`,
  },
  rustMatchRange: {
    title: 'match式を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<2-7>, <0-4>);
    for i in 0..<7-9> {
        match i {
            0..=2 => t.前に進む(),
            3 => t.左を向く(),
            4..=5 => t.前に進む(),
            _ => t.右を向く(),
        }
    }
}`,
  },
  rustMatchBlock: {
    title: 'match式を使おう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-4>);
    for i in 0..<3-6> {
        match i % 3 {
            0 => {
                t.前に進む();
                t.右を向く();
            }
            1 => {
                t.前に進む();
                t.前に進む();
            }
            _ => t.左を向く(),
        }
    }
}`,
  },
  rustMatchValue: {
    title: 'match式を使おう(5)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <1-4>);
    for i in 0..<3-5> {
        let n = match i {
            0 => 3,
            1 => 2,
            _ => 1,
        };
        for _ in 0..n {
            t.前に進む();
        }
        t.右を向く();
    }
}`,
  },
  rustChallengeI5OverlappingRanges: {
    title: '重なる条件',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    for n in 1..4 {
        if n < 3 {
            t.前に進む();
        } else if n < 4 {
            t.右を向く();
        } else {
            t.後に戻る();
        }
    }
    t.前に進む();
}`,
    generation: generation.selection,
  },
  rustChallengeI5DescendingCategories: {
    title: '減りながら分岐',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-5>);
    for n in (1..=<3-5>).rev() {
        if n > 2 {
            t.前に進む();
            t.右を向く();
        } else if n == 2 {
            t.前に進む();
        } else {
            t.左を向く();
            t.前に進む();
        }
    }
}`,
    generation: generation.selection,
  },
  rustChallengeI5ComputedSelector: {
    title: '計算した番号で選ぶ',
    program: `fn main() {
    let mut t = Turtle::new(<1-5>, <1-6>);
    let mut total = 0;
    for i in 1..=<3-6> {
        total += i;
        match total % 3 {
            0 => t.前に進む(),
            _ => t.右を向く(),
        }
    }
}`,
    generation: generation.selection,
  },
  rustChallengeI5NestedSelection: {
    title: '選んだ先の判定',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <2-4>);
    for i in 0..=<2-4> {
        match i % 2 {
            0 => {
                if i == 0 {
                    t.右を向く();
                } else {
                    t.左を向く();
                }
            }
            _ => t.前に進む(),
        }
        t.前に進む();
    }
}`,
    generation: generation.selection,
  },
  rustChallengeI5StateCycle: {
    title: '巡る状態',
    program: `fn main() {
    let mut t = Turtle::new(<1-5>, <1-5>);
    let mut state = 0;
    for _ in 1..=<3-6> {
        match state {
            0 => {
                t.前に進む();
                state = 2;
            }
            2 => {
                t.右を向く();
                state = 1;
            }
            _ => {
                t.前に進む();
                state = 0;
            }
        }
    }
}`,
    generation: generation.selection,
  },
  rustChallengeI5ExhaustiveBool: {
    title: 'すべての場合を書く',
    program: `fn main() {
    let mut t = Turtle::new(<1-5>, <0-3>);
    for i in 1..=<3-6> {
        let small = i < 3;
        match small {
            true => t.前に進む(),
            false => t.左を向く(),
        }
    }
    t.前に進む();
}`,
    generation: generation.selection,
  },
  rustChallengeI5MatchGuard: {
    title: '条件の付いたパターン',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <1-4>);
    for i in 0..=<3-6> {
        match i {
            0 => t.右を向く(),
            n if n % 3 == 0 => t.左を向く(),
            _ => t.前に進む(),
        }
    }
}`,
    generation: generation.selection,
  },
} as const satisfies Record<string, Problem>;
