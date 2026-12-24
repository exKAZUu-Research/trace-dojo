import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustMakeClass1: {
    title: '構造体を作ろう(1)',
    program: `fn main() {
    let mut w = Walker {
        t: Turtle::new(<0-7>, <0-2>),
        speed: 2,
    };
    w.move_forward();
    w.speed = <1-3>;
    w.move_forward();
}

struct Walker {
    t: Turtle,
    speed: i32,
}

impl Walker {
    fn move_forward(&mut self) {
        for _ in 0..self.speed {
            self.t.前に進む();
        }
    }
}`,
  },
  rustMakeClass4: {
    title: '構造体を作ろう(2)',
    program: `fn main() {
    let mut p = Pair {
        fast: Turtle::new(<0-3>, <0-2>),
        slow: Turtle::new(<4-6>, <0-2>),
    };
    p.move_forward();
    p.turn_right();
    p.move_forward();
}

struct Pair {
    fast: Turtle,
    slow: Turtle,
}

impl Pair {
    fn move_forward(&mut self) {
        self.fast.前に進む();
        self.fast.前に進む();
        self.slow.前に進む();
    }

    fn turn_right(&mut self) {
        self.fast.左を向く();
        self.fast.左を向く();
        self.slow.右を向く();
    }
}`,
  },
  rustMakeClass5: {
    title: '構造体を作ろう(3)',
    program: `fn main() {
    let mut o = Operator {
        t: Turtle::new(<2-5>, <0-3>),
        operation: String::from("FFRF"),
    };
    o.operate();
    o.operation = String::from("LFL");
    o.operate();
}

struct Operator {
    t: Turtle,
    operation: String,
}

impl Operator {
    fn operate(&mut self) {
        for c in self.operation.chars() {
            match c {
                'F' => self.t.前に進む(),
                'R' => self.t.右を向く(),
                _ => self.t.左を向く(),
            }
        }
    }
}`,
  },
  rustMakeClass6: {
    title: '構造体を作ろう(4)',
    program: `fn main() {
    let mut w = Walker {
        t: Turtle::new(<0-3>, <0-3>),
        speed: 1,
    };
    w.move_forward();
    w.t.右を向く();
    w.move_forward();
    w.t.左を向く();
    w.move_forward();
}

struct Walker {
    t: Turtle,
    speed: i32,
}

impl Walker {
    fn move_forward(&mut self) {
        for _ in 0..self.speed {
            self.t.前に進む();
        }
        self.speed += 1;
    }
}`,
  },
  rustSharedReceiver: {
    title: '構造体を作ろう(5)',
    program: `fn main() {
    let area = Area {
        width: <1-4>,
        height: 2,
    };
    let mut t = Turtle::new(area.half(), <0-3>);
    for _ in 0..area.half() {
        t.前に進む();
    }
    t.右を向く();
}

struct Area {
    width: i32,
    height: i32,
}

impl Area {
    fn half(&self) -> i32 {
        self.width * self.height / 2
    }
}`,
  },
  rustConstructor1: {
    title: 'new関数を使おう(1)',
    program: `fn main() {
    let mut w = Walker::new(<0-7>, <0-3>, 2);
    w.move_forward();
    w.speed = 1;
    w.move_forward();
}

struct Walker {
    t: Turtle,
    speed: i32,
}

impl Walker {
    fn new(x: i32, y: i32, speed: i32) -> Self {
        Self {
            t: Turtle::new(x, y),
            speed,
        }
    }

    fn move_forward(&mut self) {
        for _ in 0..self.speed {
            self.t.前に進む();
        }
    }
}`,
  },
  rustNewDerived: {
    title: 'new関数を使おう(2)',
    program: `fn main() {
    let mut a = Allowance::new(<3-5>, 1);
    a.step();
    a.t.右を向く();
    a.step();
}

struct Allowance {
    t: Turtle,
    left: i32,
}

impl Allowance {
    fn new(total: i32, used: i32) -> Self {
        let left = total - used;
        Self {
            t: Turtle::new(left, used),
            left,
        }
    }

    fn step(&mut self) {
        self.left -= 1;
        for _ in 0..self.left {
            self.t.前に進む();
        }
    }
}`,
  },
  rustConstructor4: {
    title: 'new関数を使おう(3)',
    program: `fn main() {
    let t = Turtle::new(<0-4>, <0-4>);
    let mut mover = Mover::new(t);
    mover.move_square(3);
    // フィールドを上書きすると、元の亀は消える。
    mover.t = Turtle::new(<0-4>, <0-4>);
    mover.move_square(2);
    mover.t.前に進む();
}

struct Mover {
    t: Turtle,
}

impl Mover {
    fn new(t: Turtle) -> Self {
        Self { t }
    }

    fn move_square(&mut self, size: i32) {
        for i in 0..size * 4 {
            if i % size == size - 1 {
                self.t.右を向く();
            } else {
                self.t.前に進む();
            }
        }
    }
}`,
  },
  rustChallengeII2ConsumeMoves: {
    title: '残り回数を使うたびに減らす',
    program: `fn main() {
    let mut b = Budget::new(<0-5>, 2);
    b.spend();
    b.t.右を向く();
    b.spend();
    b.spend();
    b.t.左を向く();
    b.t.後に戻る();
}

struct Budget {
    t: Turtle,
    remaining: i32,
}

impl Budget {
    fn new(x: i32, amount: i32) -> Self {
        Self {
            t: Turtle::new(x, 2),
            remaining: amount,
        }
    }

    fn spend(&mut self) {
        if self.remaining > 0 {
            self.t.前に進む();
            self.remaining -= 1;
        }
    }
}`,
    generation: generation.objects,
  },
  rustChallengeII2OrientedStart: {
    title: 'newが決める向き',
    program: `fn main() {
    let mut c = Compass::new(<1-5>, <1-5>);
    c.advance();
    c.t.左を向く();
    c.advance();
    c.t.後に戻る();
}

struct Compass {
    t: Turtle,
}

impl Compass {
    fn new(x: i32, y: i32) -> Self {
        let mut t = Turtle::new(x, y);
        t.右を向く();
        t.前に進む();
        Self { t }
    }

    fn advance(&mut self) {
        self.t.前に進む();
        self.t.左を向く();
    }
}`,
    generation: generation.objects,
  },
  rustChallengeII2IndependentCounters: {
    title: 'それぞれが持つ呼び出し回数',
    program: `fn main() {
    let mut a = Counter::new(<0-3>);
    let mut b = Counter::new(<4-6>);
    a.tick();
    b.tick();
    a.tick();
    a.tick();
    b.t.右を向く();
}

struct Counter {
    t: Turtle,
    count: i32,
}

impl Counter {
    fn new(x: i32) -> Self {
        Self {
            t: Turtle::new(x, 2),
            count: 0,
        }
    }

    fn tick(&mut self) {
        self.count += 1;
        if self.count == 2 {
            self.t.左を向く();
            self.t.左を向く();
        }
        self.t.前に進む();
    }
}`,
    generation: generation.objects,
  },
  rustChallengeII2FieldParameter: {
    title: '引数とフィールドに同じ名前',
    program: `fn main() {
    let mut m = Memory {
        t: Turtle::new(<0-6>, <1-4>),
        size: 1,
    };
    m.store(2);
    m.t.右を向く();
    m.store(0);
    m.t.左を向く();
    m.store(1);
    m.t.後に戻る();
}

struct Memory {
    t: Turtle,
    size: i32,
}

impl Memory {
    fn store(&mut self, size: i32) {
        let size = size + self.size;
        self.size = size - 2;
        if size > 1 {
            self.t.前に進む();
        }
    }
}`,
    generation: generation.objects,
  },
  rustChallengeII2ConsumeSelf: {
    title: '亀を取り出して終わるメソッド',
    program: `fn main() {
    let mut p = Painter {
        t: Turtle::new(<0-4>, <0-4>),
        steps: 2,
    };
    p.draw();
    let mut t = p.finish();
    t.前に進む();
    t.左を向く();
}

struct Painter {
    t: Turtle,
    steps: i32,
}

impl Painter {
    fn draw(&mut self) {
        for _ in 0..self.steps {
            self.t.前に進む();
        }
    }

    fn finish(mut self) -> Turtle {
        self.t.右を向く();
        self.t
    }
}`,
    generation: generation.objects,
  },
  rustChallengeII2DelayedRequest: {
    title: '前の要求を次の呼び出しで使う',
    program: `fn main() {
    let mut d = Delayed {
        t: Turtle::new(<0-4>, <0-3>),
        previous: 0,
    };
    d.request(<1-3>);
    d.t.右を向く();
    d.request(0);
    d.request(2);
    d.t.左を向く();
    d.request(1);
}

struct Delayed {
    t: Turtle,
    previous: i32,
}

impl Delayed {
    fn request(&mut self, next: i32) {
        for _ in 0..self.previous {
            self.t.前に進む();
        }
        self.previous = next;
    }
}`,
    generation: generation.objects,
  },
  rustChallengeII2ComposedAction: {
    title: '二つのメソッドが同じ数を使う',
    program: `fn main() {
    let mut p = PairAction {
        t: Turtle::new(<0-4>, <0-4>),
        count: 0,
    };
    p.run();
    p.run();
    p.t.後に戻る();
    p.t.左を向く();
}

struct PairAction {
    t: Turtle,
    count: i32,
}

impl PairAction {
    fn run(&mut self) {
        self.mark();
        self.choose();
    }

    fn mark(&mut self) {
        self.count += 1;
        self.t.前に進む();
    }

    fn choose(&mut self) {
        if self.count == 1 {
            self.t.右を向く();
        } else {
            self.t.左を向く();
        }
        self.t.前に進む();
    }
}`,
    generation: generation.objects,
  },
} as const satisfies Record<string, Problem>;
