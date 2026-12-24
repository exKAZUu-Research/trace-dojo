import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustArray1: {
    title: '配列を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-5>);
    let arr = [2, <1-4>, <1-3>];
    for i in 0..arr.len() {
        n歩前に進める(&mut t, arr[i]);
        t.右を向く();
    }
}

fn n歩前に進める(t: &mut Turtle, n: i32) {
    for _ in 0..n {
        t.前に進む();
    }
}`,
  },
  rustArray4: {
    title: '配列を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-5>);
    let arr = [0, 1, 0, 2, 0];
    for cmd in arr {
        match cmd {
            0 => t.前に進む(),
            1 => t.右を向く(),
            _ => t.左を向く(),
        }
    }
}`,
  },
  rustVecPush: {
    title: '配列を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <1-4>);
    let mut v = vec![2, <1-4>];
    v.push(<1-3>);
    for n in &v {
        n歩前に進める(&mut t, *n);
        t.右を向く();
    }
}

fn n歩前に進める(t: &mut Turtle, n: i32) {
    for _ in 0..n {
        t.前に進む();
    }
}`,
  },
  rustArray5: {
    title: '配列を使おう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-3>);
    let arr = [0, 1, 0, 2, 0, 3, 0];
    let mut steps = 1;
    for cmd in arr {
        match cmd {
            0 => {
                for _ in 0..steps {
                    t.前に進む();
                }
            }
            1 => t.右を向く(),
            2 => t.左を向く(),
            _ => steps += 1,
        }
    }
}`,
  },
  rustString1: {
    title: '文字列を使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-5>);
    let s = "frflf";
    for c in s.chars() {
        match c {
            'f' => t.前に進む(),
            'r' => t.右を向く(),
            _ => t.左を向く(),
        }
    }
}`,
  },
  rustString4: {
    title: '文字列を使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-6>);
    let cmds = ["ri", "aa", "fo"];
    for cmd in cmds {
        t.前に進む();
        parse(&mut t, cmd);
    }
}

fn parse(t: &mut Turtle, c: &str) {
    if c == "fo" {
        t.後に戻る();
    } else if c == "ri" {
        t.右を向く();
    }
}`,
  },
  rustString5: {
    title: '文字列を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-2>);
    let cmds = ["ri", "add", "fo", "add", "le", "fo", "fo"];
    let mut x = 0;
    for cmd in cmds {
        match cmd {
            "add" => x += 1,
            "fo" => n歩前に進める(&mut t, x),
            "ri" => t.右を向く(),
            _ => t.左を向く(),
        }
    }
}

fn n歩前に進める(t: &mut Turtle, n: i32) {
    for _ in 0..n {
        t.前に進む();
    }
}`,
  },
  rustStringPush: {
    title: '文字列を使おう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-5>);
    let mut s = String::from("ff");
    s.push('r');
    s.push_str("fr");
    for c in s.chars() {
        if c == 'r' {
            t.右を向く();
        } else {
            t.前に進む();
        }
    }
}`,
  },
  rustChallengeI8ReverseArray: {
    title: '後ろから読む配列',
    program: `fn main() {
    let values = [1, 2, <3-6>];
    let mut x = 0;
    for i in (1..values.len()).rev() {
        x = values[i] - x;
    }
    let mut t = Turtle::new(x + 4, <0-5>);
    t.前に進む();
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.arrays,
  },
  rustChallengeI8MutateBeforeRead: {
    title: '書き換えてから読む',
    program: `fn main() {
    let mut values = [0, <0-3>];
    values[0] = values[1] + 1;
    let mut total = 0;
    for value in values {
        total += value;
    }
    let mut t = Turtle::new(total, <0-6>);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.arrays,
  },
  rustChallengeI8AdjacentComparison: {
    title: '隣の値を比べる',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-5>);
    let values = [1, 3, 2];
    for i in 0..values.len() - 1 {
        if values[i] < values[i + 1] {
            t.右を向く();
        }
        t.前に進む();
    }
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.arrays,
  },
  rustChallengeI8FirstMatch: {
    title: '最初の一致を探す',
    program: `fn main() {
    let values = [2, 4, 4];
    let columns = [<0-2>, <2-4>, <4-6>];
    let mut found = 0;
    for i in 0..values.len() {
        if values[i] == 4 {
            found = i;
            break;
        }
    }
    let mut t = Turtle::new(columns[found], <0-6>);
    t.前に進む();
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.arrays,
  },
  rustChallengeI8CopiedElement: {
    title: '要素のコピー',
    program: `fn main() {
    let values = [<1-5>, 3];
    let mut copied = values[0];
    copied += 1;
    let mut t = Turtle::new(values[0], copied);
    t.前に進む();
    t.左を向く();
    t.前に進む();
    t.後に戻る();
}`,
    generation: generation.arrays,
  },
  rustChallengeI8CharacterCount: {
    title: '文字を数える',
    program: `fn main() {
    let text = "abca";
    let mut count = 0;
    for c in text.chars() {
        if c == 'a' {
            count += 1;
        }
    }
    let mut t = Turtle::new(count, <0-6>);
    t.前に進む();
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.arrays,
  },
  rustChallengeI8ReverseCharacters: {
    title: '文字列を逆に読む',
    program: `fn main() {
    let mut t = Turtle::new(<1-7>, <0-5>);
    let text = "oxoo";
    for c in text.chars().rev() {
        if c == 'x' {
            t.左を向く();
        } else {
            t.前に進む();
        }
    }
    t.後に戻る();
}`,
    generation: generation.arrays,
  },
  rustChallengeI8WordLengths: {
    title: '単語の長さの合計',
    program: `fn main() {
    let words = ["go", "a"];
    let mut total = 0;
    for word in words {
        total += word.len();
    }
    let mut t = Turtle::new(<0-7>, <0-4>);
    for _ in 0..total {
        t.前に進む();
    }
    t.左を向く();
}`,
    generation: generation.arrays,
  },
  rustChallengeI8DelimiterStop: {
    title: '区切りで止める',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-5>);
    let text = "ab|c";
    for c in text.chars() {
        if c == '|' {
            t.右を向く();
            break;
        }
        t.前に進む();
    }
    t.前に進む();
}`,
    generation: generation.arrays,
  },
} as const satisfies Record<string, Problem>;
