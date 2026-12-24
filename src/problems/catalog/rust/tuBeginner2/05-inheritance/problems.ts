import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustInheritance2: {
    title: 'トレイトを使おう(1)',
    program: `fn main() {
    let mut c = CurveTurtle {
        t: Turtle::new(<0-4>, <0-4>),
    };
    c.draw_curve();
}

trait DrawLine {
    fn turtle(&mut self) -> &mut Turtle;

    fn draw_line(&mut self) {
        self.turtle().前に進む();
        self.turtle().前に進む();
    }
}

struct CurveTurtle {
    t: Turtle,
}

impl DrawLine for CurveTurtle {
    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }
}

impl CurveTurtle {
    fn draw_curve(&mut self) {
        self.draw_line();
        self.t.右を向く();
        self.draw_line();
    }
}`,
  },
  rustTraitTwoTypes: {
    title: 'トレイトを使おう(2)',
    program: `fn main() {
    let mut a = Straight {
        t: Turtle::new(<0-3>, <0-3>),
    };
    let mut b = Corner {
        t: Turtle::new(<4-6>, <0-3>),
    };
    a.draw();
    b.draw();
    a.draw();
}

trait Draw {
    fn draw(&mut self);
}

struct Straight {
    t: Turtle,
}

impl Draw for Straight {
    fn draw(&mut self) {
        self.t.前に進む();
        self.t.前に進む();
    }
}

struct Corner {
    t: Turtle,
}

impl Draw for Corner {
    fn draw(&mut self) {
        self.t.前に進む();
        self.t.左を向く();
        self.t.前に進む();
    }
}`,
  },
  rustInheritance4: {
    title: 'トレイトを使おう(3)',
    program: `fn main() {
    let mut s = SquareTurtle {
        t: Turtle::new(<0-5>, <0-5>),
    };
    s.draw_square();
}

trait Draw {
    fn turtle(&mut self) -> &mut Turtle;

    fn draw_corner(&mut self) {
        self.turtle().前に進む();
        self.turtle().右を向く();
    }

    fn draw_curve(&mut self) {
        self.draw_corner();
        self.draw_corner();
    }

    fn draw_square(&mut self) {
        self.draw_curve();
        self.draw_curve();
    }
}

struct SquareTurtle {
    t: Turtle,
}

impl Draw for SquareTurtle {
    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }
}`,
  },
  rustOverride1: {
    title: 'デフォルト実装を上書きしよう(1)',
    program: `fn main() {
    let mut a = SlowTurtle {
        t: Turtle::new(<0-3>, <0-4>),
    };
    let mut b = FastTurtle {
        t: Turtle::new(<3-7>, <0-4>),
    };
    a.draw_line();
    b.draw_line();
}

trait DrawLine {
    fn turtle(&mut self) -> &mut Turtle;

    fn length(&self) -> i32 {
        2
    }

    fn draw_line(&mut self) {
        for _ in 0..self.length() {
            self.turtle().前に進む();
        }
    }
}

struct SlowTurtle {
    t: Turtle,
}

impl DrawLine for SlowTurtle {
    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }
}

struct FastTurtle {
    t: Turtle,
}

impl DrawLine for FastTurtle {
    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }

    fn length(&self) -> i32 {
        3
    }
}`,
  },
  rustOverrideField: {
    title: 'デフォルト実装を上書きしよう(2)',
    program: `fn main() {
    let mut w = GrowingTurtle {
        t: Turtle::new(<0-4>, 0),
        base: <0-2>,
    };
    w.draw_line();
    w.base += 1;
    w.draw_line();
}

trait DrawLine {
    fn turtle(&mut self) -> &mut Turtle;

    fn length(&self) -> i32 {
        1
    }

    fn draw_line(&mut self) {
        for _ in 0..self.length() {
            self.turtle().前に進む();
        }
        self.turtle().右を向く();
    }
}

struct GrowingTurtle {
    t: Turtle,
    base: i32,
}

impl DrawLine for GrowingTurtle {
    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }

    fn length(&self) -> i32 {
        self.base + 1
    }
}`,
  },
  rustPolymorphism1: {
    title: '型ごとの動作を呼び分けよう(1)',
    program: `fn main() {
    let mut ts: Vec<Box<dyn Draw>> = Vec::new();
    ts.push(Box::new(LineTurtle {
        t: Turtle::new(<0-3>, <0-3>),
    }));
    ts.push(Box::new(CurveTurtle {
        t: Turtle::new(<3-6>, <0-3>),
    }));
    for t in &mut ts {
        t.draw();
    }
}

trait Draw {
    fn draw(&mut self);
}

struct LineTurtle {
    t: Turtle,
}

impl Draw for LineTurtle {
    fn draw(&mut self) {
        self.t.前に進む();
        self.t.前に進む();
        self.t.前に進む();
    }
}

struct CurveTurtle {
    t: Turtle,
}

impl Draw for CurveTurtle {
    fn draw(&mut self) {
        self.t.前に進む();
        self.t.右を向く();
        self.t.前に進む();
    }
}`,
  },
  rustDynArgument: {
    title: '型ごとの動作を呼び分けよう(2)',
    program: `fn main() {
    let mut a = Forward {
        t: Turtle::new(<0-3>, <0-3>),
    };
    let mut b = Backward {
        t: Turtle::new(<4-7>, <2-4>),
    };
    repeat(&mut a, <2-4>);
    repeat(&mut b, 2);
}

fn repeat(s: &mut dyn Step, times: i32) {
    for _ in 0..times {
        s.step();
    }
}

trait Step {
    fn step(&mut self);
}

struct Forward {
    t: Turtle,
}

impl Step for Forward {
    fn step(&mut self) {
        self.t.前に進む();
    }
}

struct Backward {
    t: Turtle,
}

impl Step for Backward {
    fn step(&mut self) {
        self.t.後に戻る();
    }
}`,
  },
  rustChallengeII5WrapDefault: {
    title: '別のデフォルト実装を使う動作',
    program: `fn main() {
    let mut r = Returner {
        t: Turtle::new(<1-5>, <0-4>),
    };
    r.act();
    r.t.左を向く();
    r.act();
}

trait Act {
    fn turtle(&mut self) -> &mut Turtle;

    fn base(&mut self) {
        self.turtle().前に進む();
        self.turtle().右を向く();
        self.turtle().前に進む();
    }

    fn act(&mut self);
}

struct Returner {
    t: Turtle,
}

impl Act for Returner {
    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }

    fn act(&mut self) {
        self.base();
        self.t.後に戻る();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII5TemplateDispatch: {
    title: 'デフォルト実装から型ごとの動作を呼ぶ',
    program: `fn main() {
    let mut a = Alternating {
        t: Turtle::new(<0-5>, <1-5>),
        count: 0,
    };
    a.pair();
    a.pair();
}

trait Unit {
    fn unit(&mut self);

    fn pair(&mut self) {
        self.unit();
        self.unit();
    }
}

struct Alternating {
    t: Turtle,
    count: i32,
}

impl Unit for Alternating {
    fn unit(&mut self) {
        self.count += 1;
        if self.count % 2 == 0 {
            self.t.右を向く();
        }
        self.t.前に進む();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII5ReboundBase: {
    title: '同じ名前で異なる型を呼ぶ',
    program: `fn main() {
    let mut a = Left {
        t: Turtle::new(<1-3>, <1-5>),
    };
    let mut b = Right {
        t: Turtle::new(<4-6>, <1-5>),
    };
    let mut selected: &mut dyn Act = &mut a;
    selected.act();
    selected = &mut b;
    selected.act();
    selected.act();
    a.act();
}

trait Act {
    fn act(&mut self);
}

struct Left {
    t: Turtle,
}

impl Act for Left {
    fn act(&mut self) {
        self.t.前に進む();
        self.t.左を向く();
    }
}

struct Right {
    t: Turtle,
}

impl Act for Right {
    fn act(&mut self) {
        self.t.右を向く();
        self.t.前に進む();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII5MixedHelpers: {
    title: 'そのままの動作と上書きした動作',
    program: `fn main() {
    let mut c = Changed {
        t: Turtle::new(<0-4>, <0-3>),
    };
    c.draw();
    c.draw();
}

trait Draw {
    fn turtle(&mut self) -> &mut Turtle;

    fn first(&mut self) {
        self.turtle().前に進む();
        self.turtle().右を向く();
    }

    fn second(&mut self) {
        self.turtle().後に戻る();
    }

    fn draw(&mut self) {
        self.first();
        self.second();
    }
}

struct Changed {
    t: Turtle,
}

impl Draw for Changed {
    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }

    fn second(&mut self) {
        self.t.前に進む();
        self.t.左を向く();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII5TraitConst: {
    title: '型ごとに決まる定数',
    program: `fn main() {
    let mut a = Short {
        t: Turtle::new(<0-3>, <0-3>),
    };
    let mut b = Long {
        t: Turtle::new(<3-7>, <0-3>),
    };
    a.draw();
    b.draw();
    a.t.右を向く();
}

trait Draw {
    const LENGTH: i32;

    fn turtle(&mut self) -> &mut Turtle;

    fn draw(&mut self) {
        for _ in 0..Self::LENGTH {
            self.turtle().前に進む();
        }
    }
}

struct Short {
    t: Turtle,
}

impl Draw for Short {
    const LENGTH: i32 = <1-3>;

    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }
}

struct Long {
    t: Turtle,
}

impl Draw for Long {
    const LENGTH: i32 = 3;

    fn turtle(&mut self) -> &mut Turtle {
        &mut self.t
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII5TwoTraits: {
    title: '二つのトレイトを持つ型',
    program: `fn main() {
    let mut r = Robot {
        t: Turtle::new(<0-4>, <0-4>),
    };
    r.walk();
    r.turn();
    r.walk();
    r.turn();
}

trait Walk {
    fn walk(&mut self);
}

trait Turn {
    fn turn(&mut self);
}

struct Robot {
    t: Turtle,
}

impl Walk for Robot {
    fn walk(&mut self) {
        self.t.前に進む();
        self.t.前に進む();
    }
}

impl Turn for Robot {
    fn turn(&mut self) {
        self.t.後に戻る();
        self.t.右を向く();
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII5ReplacedBox: {
    title: '箱の中身を別の型に替える',
    program: `fn main() {
    let mut current: Box<dyn Act> = Box::new(Line {
        t: Turtle::new(<0-6>, 0),
    });
    current.act();
    // 上書きすると、元の値が持っていた亀は消える。
    current = Box::new(Hook {
        t: Turtle::new(<0-6>, <3-6>),
    });
    current.act();
}

trait Act {
    fn act(&mut self);
}

struct Line {
    t: Turtle,
}

impl Act for Line {
    fn act(&mut self) {
        self.t.前に進む();
        self.t.前に進む();
    }
}

struct Hook {
    t: Turtle,
}

impl Act for Hook {
    fn act(&mut self) {
        self.t.右を向く();
        self.t.前に進む();
        self.t.右を向く();
        self.t.前に進む();
    }
}`,
    generation: generation.modifiers,
  },
} as const satisfies Record<string, Problem>;
