import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustStaticMethod1: {
    title: '関連関数を使おう(1)',
    program: `fn main() {
    let mut t1 = Turtle::new(<0-3>, <0-3>);
    Controller::move_two_steps(&mut t1);
    let mut t2 = Turtle::new(<3-6>, <3-5>);
    Controller::move_two_steps(&mut t2);
}

struct Controller;

impl Controller {
    fn move_two_steps(t: &mut Turtle) {
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  rustStaticMethod4: {
    title: '関連関数を使おう(2)',
    program: `fn main() {
    let mut t1 = Turtle::new(<0-3>, <0-3>);
    Controller::draw_square(&mut t1, 4);
    let mut t2 = Turtle::new(<4-6>, <4-6>);
    Controller::draw_square(&mut t2, 2);
}

struct Controller;

impl Controller {
    fn draw_square(t: &mut Turtle, size: i32) {
        for _ in 0..4 {
            Self::draw_line(t, size - 1);
            t.右を向く();
        }
    }

    fn draw_line(t: &mut Turtle, n: i32) {
        for _ in 0..n {
            t.前に進む();
        }
    }
}`,
  },
  rustNamedConstructors: {
    title: '関連関数を使おう(3)',
    program: `fn main() {
    let mut a = Walker::slow(<0-3>);
    let mut b = Walker::fast(<3-7>);
    a.move_forward();
    b.move_forward();
    a.move_forward();
}

struct Walker {
    t: Turtle,
    speed: i32,
}

impl Walker {
    fn slow(x: i32) -> Self {
        Self {
            t: Turtle::new(x, 0),
            speed: 1,
        }
    }

    fn fast(x: i32) -> Self {
        Self {
            t: Turtle::new(x, 1),
            speed: 3,
        }
    }

    fn move_forward(&mut self) {
        for _ in 0..self.speed {
            self.t.前に進む();
        }
    }
}`,
  },
  rustConstSpeed: {
    title: '関連定数を使おう(1)',
    program: `fn main() {
    let mut w = Walker {
        t: Turtle::new(<0-3>, <0-3>),
    };
    w.move_forward();
    w.t.右を向く();
    w.move_forward();
}

struct Walker {
    t: Turtle,
}

impl Walker {
    const SPEED: i32 = <2-4>;

    fn move_forward(&mut self) {
        for _ in 0..Self::SPEED {
            self.t.前に進む();
        }
    }
}`,
  },
  rustConstLimit: {
    title: '関連定数を使おう(2)',
    program: `fn main() {
    let mut w = Walker {
        t: Turtle::new(<0-4>, <2-4>),
        speed: <1-3>,
    };
    for _ in 0..3 {
        w.accelerate();
        w.t.右を向く();
    }
}

struct Walker {
    t: Turtle,
    speed: i32,
}

impl Walker {
    const MAX: i32 = 3;

    fn accelerate(&mut self) {
        for _ in 0..self.speed {
            self.t.前に進む();
        }
        if self.speed < Self::MAX {
            self.speed += 1;
        }
    }
}`,
  },
  rustConstPerType: {
    title: '関連定数を使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-4>);
    for _ in 0..Short::LENGTH {
        t.前に進む();
    }
    t.右を向く();
    for _ in 0..Long::LENGTH {
        t.前に進む();
    }
}

struct Short;

impl Short {
    const LENGTH: i32 = <1-3>;
}

struct Long;

impl Long {
    const LENGTH: i32 = Short::LENGTH + 2;
}`,
  },
  rustConstRoute: {
    title: '関連定数を使おう(4)',
    program: `fn main() {
    let mut w = Walker {
        t: Turtle::new(<0-3>, <1-5>),
    };
    w.follow();
    w.follow();
}

struct Walker {
    t: Turtle,
}

impl Walker {
    const ROUTE: [i32; 3] = [1, 0, 2];

    fn follow(&mut self) {
        for step in Self::ROUTE {
            if step == 0 {
                self.t.右を向く();
            }
            for _ in 0..step {
                self.t.前に進む();
            }
        }
    }
}`,
  },
  rustChallengeII4PairUtility: {
    title: '二つの亀を関連関数へ渡す',
    program: `fn main() {
    let mut a = Turtle::new(<1-3>, <1-6>);
    let mut b = Turtle::new(<4-6>, <1-6>);
    Utility::cross(&mut a, &mut b);
    a.後に戻る();
    Utility::cross(&mut b, &mut a);
}

struct Utility;

impl Utility {
    fn cross(first: &mut Turtle, second: &mut Turtle) {
        first.左を向く();
        first.前に進む();
        second.右を向く();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII4OffsetReturn: {
    title: '定数の差分を使った計算',
    program: `fn main() {
    let first = Offset::position(<0-3>);
    let second = Offset::position(first);
    let mut t = Turtle::new(first, second);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}

struct Offset;

impl Offset {
    const SHIFT: i32 = 1;

    fn position(origin: i32) -> i32 {
        origin + Self::SHIFT
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII4CommonBudget: {
    title: '二つの値で残りを分ける',
    program: `fn main() {
    let mut left = 3;
    let mut a = Sharer {
        t: Turtle::new(<0-3>, <0-3>),
    };
    let mut b = Sharer {
        t: Turtle::new(<4-6>, <0-3>),
    };
    a.advance(&mut left);
    b.advance(&mut left);
    a.advance(&mut left);
    b.advance(&mut left);
}

struct Sharer {
    t: Turtle,
}

impl Sharer {
    fn advance(&mut self, left: &mut i32) {
        if *left > 0 {
            self.t.前に進む();
            *left -= 1;
        }
        self.t.右を向く();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII4DefaultMode: {
    title: '定数の初期値と個別の値',
    program: `fn main() {
    let mut a = Walker::new(<1-3>);
    let mut b = Walker::new(<4-6>);
    a.mode += 1;
    a.advance();
    b.advance();
    b.mode = Walker::DEFAULT_MODE + 1;
    b.advance();
}

struct Walker {
    t: Turtle,
    mode: i32,
}

impl Walker {
    const DEFAULT_MODE: i32 = 1;

    fn new(x: i32) -> Self {
        Self {
            t: Turtle::new(x, 2),
            mode: Self::DEFAULT_MODE,
        }
    }

    fn advance(&mut self) {
        if self.mode == Self::DEFAULT_MODE {
            self.t.右を向く();
        } else {
            self.t.左を向く();
        }
        self.t.前に進む();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII4ResetToConst: {
    title: '決まった値へ戻す',
    program: `fn main() {
    let mut c = Countdown {
        t: Turtle::new(<0-4>, <1-5>),
        count: Countdown::START,
    };
    c.act();
    c.act();
    c.act();
    c.act();
}

struct Countdown {
    t: Turtle,
    count: i32,
}

impl Countdown {
    const START: i32 = 2;

    fn act(&mut self) {
        self.count -= 1;
        self.t.前に進む();
        if self.count == 0 {
            self.t.右を向く();
            self.count = Self::START;
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII4IssuedNumber: {
    title: '作った順の番号を保存',
    program: `fn main() {
    let mut next = 0;
    let mut a = Ticket::new(<1-3>, &mut next);
    let mut b = Ticket::new(<5-7>, &mut next);
    a.mark();
    b.mark();
    a.mark();
}

struct Ticket {
    t: Turtle,
    number: i32,
}

impl Ticket {
    fn new(x: i32, next: &mut i32) -> Self {
        let number = *next;
        *next += 1;
        Self {
            t: Turtle::new(x, 2),
            number,
        }
    }

    fn mark(&mut self) {
        if self.number == 0 {
            self.t.右を向く();
        } else {
            self.t.左を向く();
        }
        self.t.前に進む();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII4MakeAndMove: {
    title: '作る関数と動かすメソッド',
    program: `fn main() {
    let mut a = Runner::at_column(<0-6>);
    a.run();
    // 上書きすると、元の値が持っていた亀は消える。
    a = Runner::at_row(<0-4>);
    a.run();
    a.t.右を向く();
}

struct Runner {
    t: Turtle,
}

impl Runner {
    const EDGE: i32 = 0;

    fn at_column(x: i32) -> Self {
        Self {
            t: Turtle::new(x, Self::EDGE),
        }
    }

    fn at_row(y: i32) -> Self {
        Self {
            t: Turtle::new(Self::EDGE, y),
        }
    }

    fn run(&mut self) {
        self.t.前に進む();
        self.t.前に進む();
    }
}`,
    generation: generation.modifiers,
  },
} as const satisfies Record<string, Problem>;
