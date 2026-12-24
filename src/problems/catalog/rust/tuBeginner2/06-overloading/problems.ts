import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustUseMax: {
    title: 'useを使おう(1)',
    program: `use std::cmp::max;

fn main() {
    let a = <1-4>;
    let b = 2;
    let mut t = Turtle::new(<0-7>, b);
    for _ in 0..max(a, b) {
        t.前に進む();
    }
    t.右を向く();
}`,
  },
  rustUseSwap: {
    title: 'useを使おう(2)',
    program: `use std::mem::swap;

fn main() {
    let mut x = <0-3>;
    let mut y = <3-6>;
    swap(&mut x, &mut y);
    let mut t = Turtle::new(x, y);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
  },
  rustUseModule: {
    title: 'useを使おう(3)',
    program: `use pen::draw_line;

fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    draw_line(&mut t);
    t.右を向く();
    pen::draw_hook(&mut t);
}

mod pen {
    pub fn draw_line(t: &mut Turtle) {
        t.前に進む();
        t.前に進む();
    }

    pub fn draw_hook(t: &mut Turtle) {
        draw_line(t);
        t.左を向く();
    }
}`,
  },
  rustOverload1: {
    title: 'いろいろな引数を受け取ろう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    draw_line_by(&mut t, <1-3>);
    t.右を向く();
    draw_line(&mut t);
}

// 同じ名前の関数は二つ作れないので、引数の違う関数には別の名前を付ける。
fn draw_line(t: &mut Turtle) {
    draw_line_by(t, 2);
}

fn draw_line_by(t: &mut Turtle, steps: i32) {
    for _ in 0..steps {
        t.前に進む();
    }
}`,
  },
  rustOptionDefault: {
    title: 'いろいろな引数を受け取ろう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-4>);
    draw_line(&mut t, Some(<1-4>));
    t.右を向く();
    draw_line(&mut t, None);
}

fn draw_line(t: &mut Turtle, steps: Option<i32>) {
    let n = steps.unwrap_or(1);
    for _ in 0..n {
        t.前に進む();
    }
}`,
  },
  rustOptionIfLet: {
    title: 'いろいろな引数を受け取ろう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <1-5>);
    advance(&mut t, None);
    advance(&mut t, Some(<2-4>));
    advance(&mut t, None);
}

fn advance(t: &mut Turtle, extra: Option<i32>) {
    t.前に進む();
    if let Some(n) = extra {
        t.右を向く();
        for _ in 0..n {
            t.前に進む();
        }
    }
}`,
  },
  rustOverload2: {
    title: 'いろいろな引数を受け取ろう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    operate(&mut t, Command::Forward(<1-3>));
    operate(&mut t, Command::TurnRight);
    operate(&mut t, Command::Forward(2));
}

enum Command {
    Forward(i32),
    TurnRight,
}

fn operate(t: &mut Turtle, command: Command) {
    match command {
        Command::Forward(n) => {
            for _ in 0..n {
                t.前に進む();
            }
        }
        Command::TurnRight => t.右を向く(),
    }
}`,
  },
  rustPassByCopy: {
    title: '引数の渡し方を使い分けよう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-4>);
    let mut n = <1-3>;
    advance(&mut t, n);
    t.右を向く();
    increase(&mut n);
    advance(&mut t, n);
}

fn advance(t: &mut Turtle, mut n: i32) {
    while n > 0 {
        t.前に進む();
        n -= 1;
    }
}

fn increase(n: &mut i32) {
    *n += 1;
}`,
  },
  rustPassSlice: {
    title: '引数の渡し方を使い分けよう(2)',
    program: `fn main() {
    let lengths = vec![<1-3>, 2];
    let mut t = Turtle::new(<0-3>, total(&lengths));
    for n in &lengths {
        for _ in 0..*n {
            t.後に戻る();
        }
        t.左を向く();
    }
}

fn total(values: &[i32]) -> i32 {
    let mut sum = 0;
    for value in values {
        sum += value;
    }
    sum
}`,
  },
  rustPassMutVec: {
    title: '引数の渡し方を使い分けよう(3)',
    program: `fn main() {
    let mut lengths = vec![<1-3>];
    extend(&mut lengths);
    extend(&mut lengths);
    let mut t = Turtle::new(<0-4>, <2-5>);
    for n in lengths {
        for _ in 0..n {
            t.前に進む();
        }
        t.右を向く();
    }
}

fn extend(values: &mut Vec<i32>) {
    let last = values[values.len() - 1];
    values.push(last + 1);
}`,
  },
  rustChallengeII6StoredDefault: {
    title: '渡さなければ保存値を使う',
    program: `fn main() {
    let mut d = Dial {
        t: Turtle::new(<0-4>, <1-4>),
        amount: 3,
    };
    d.act(None);
    d.amount = <1-3>;
    d.act(Some(0));
    d.act(None);
}

struct Dial {
    t: Turtle,
    amount: i32,
}

impl Dial {
    fn act(&mut self, value: Option<i32>) {
        let n = value.unwrap_or(self.amount);
        for _ in 0..n {
            self.t.前に進む();
        }
        self.t.右を向く();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII6PartialUpdate: {
    title: '渡された値だけ更新する',
    program: `fn main() {
    let mut d = Dial {
        t: Turtle::new(<1-6>, <1-5>),
        left: 0,
        right: 0,
    };
    d.change(2, Some(1));
    d.advance();
    d.change(1, None);
    d.advance();
}

struct Dial {
    t: Turtle,
    left: i32,
    right: i32,
}

impl Dial {
    fn change(&mut self, left: i32, right: Option<i32>) {
        self.left = left;
        if let Some(value) = right {
            self.right = value;
        }
    }

    fn advance(&mut self) {
        if self.left > self.right {
            self.t.右を向く();
        } else {
            self.t.左を向く();
        }
        self.t.前に進む();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII6ObjectOrDefault: {
    title: '渡された亀と保存した亀を使い分ける',
    program: `fn main() {
    let mut b = Turtle::new(<4-6>, <1-4>);
    let mut d = Dial {
        saved: Turtle::new(<0-3>, <1-4>),
    };
    d.draw(None);
    d.draw(Some(&mut b));
    d.draw(None);
    b.左を向く();
}

struct Dial {
    saved: Turtle,
}

impl Dial {
    fn draw(&mut self, target: Option<&mut Turtle>) {
        match target {
            Some(t) => t.前に進む(),
            None => {
                self.saved.右を向く();
                self.saved.前に進む();
            }
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII6SliceLength: {
    title: '長さの違う配列を受け取る',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    draw(&mut t, &[<1-3>]);
    draw(&mut t, &[1, 1]);
}

fn draw(t: &mut Turtle, steps: &[i32]) {
    for step in steps {
        for _ in 0..*step {
            t.前に進む();
        }
        t.右を向く();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII6LendThenGive: {
    title: '貸した後に渡す',
    program: `fn main() {
    let commands = vec![1, 0, 1, 1];
    let mut t = Turtle::new(<0-5>, count(&commands));
    follow(&mut t, commands);
    t.左を向く();
}

fn count(commands: &Vec<i32>) -> i32 {
    let mut n = <0-3>;
    for command in commands {
        if *command == 0 {
            n += 1;
        }
    }
    n
}

fn follow(t: &mut Turtle, commands: Vec<i32>) {
    for command in commands {
        if command == 0 {
            t.右を向く();
        } else {
            t.前に進む();
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII6ReturnTuple: {
    title: '二つの値を返す',
    program: `fn main() {
    let (x, y) = split(<7-13>);
    let mut t = Turtle::new(x, y);
    t.前に進む();
    t.右を向く();
    t.前に進む();
}

fn split(n: i32) -> (i32, i32) {
    (n / 3, n % 3)
}`,
    generation: generation.modifiers,
  },
  rustChallengeII6DependentBorrows: {
    title: '借りた二つの数を順に変える',
    program: `fn main() {
    let mut x = <1-4>;
    let mut y = 5;
    shift(&mut x, &mut y);
    let mut t = Turtle::new(x, y);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}

fn shift(a: &mut i32, b: &mut i32) {
    *a += 1;
    *b -= *a;
}`,
    generation: generation.modifiers,
  },
} as const satisfies Record<string, Problem>;
