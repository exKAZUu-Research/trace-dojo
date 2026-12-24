import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustEncapsulation: {
    title: 'カプセル化(1)',
    program: `use walker::Walker;

fn main() {
    let mut w = Walker::new(<0-7>, <0-2>);
    w.move_forward();
    w.change_speed(<1-3>);
    w.move_forward();
}

mod walker {
    // pubを付けないフィールドは、このmodの外から使えない。
    pub struct Walker {
        t: Turtle,
        speed: i32,
    }

    impl Walker {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                speed: 2,
            }
        }

        pub fn move_forward(&mut self) {
            for _ in 0..self.speed {
                self.t.前に進む();
            }
        }

        pub fn change_speed(&mut self, speed: i32) {
            self.speed = speed;
        }
    }
}`,
  },
  rustWithEncapsulation3: {
    title: 'カプセル化(2)',
    program: `use walker::Walker;

fn main() {
    let mut w = Walker::new(<0-3>, 0, 1);
    w.move_forward();
    w.move_forward();
    // 上書きすると、元の値が持っていた亀は消える。
    w = Walker::new(<0-7>, 2, w.speed() * 2);
    w.move_forward();
}

mod walker {
    pub struct Walker {
        t: Turtle,
        speed: i32,
    }

    impl Walker {
        pub fn new(x: i32, y: i32, speed: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                speed,
            }
        }

        pub fn speed(&self) -> i32 {
            self.speed
        }

        pub fn move_forward(&mut self) {
            for _ in 0..self.speed {
                self.t.前に進む();
            }
        }
    }
}`,
  },
  rustWithoutEncapsulation: {
    title: 'カプセル化なし(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-5>);
    draw_square(&mut t, 2);
    draw_square(&mut t, 3);
}

fn draw_square(t: &mut Turtle, size: i32) {
    for _ in 0..4 {
        for _ in 0..size - 1 {
            t.前に進む();
        }
        t.右を向く();
    }
}`,
  },
  rustWithoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-3>);
    draw_curve(&mut t, <2-4>);
}

fn draw_curve(t: &mut Turtle, speed: i32) {
    draw_line(t, speed);
    t.右を向く();
    draw_line(t, speed);
}

fn draw_line(t: &mut Turtle, speed: i32) {
    for _ in 0..speed {
        t.前に進む();
    }
}`,
  },
  rustWithEncapsulation: {
    title: 'カプセル化あり(1)',
    program: `use square::SquareTurtle;

fn main() {
    let mut s = SquareTurtle::new(<0-5>, <0-5>);
    s.draw(3);
    s.draw(2);
}

mod square {
    pub struct SquareTurtle {
        t: Turtle,
    }

    impl SquareTurtle {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
            }
        }

        pub fn draw(&mut self, size: i32) {
            for _ in 0..4 {
                for _ in 0..size - 1 {
                    self.t.前に進む();
                }
                self.t.右を向く();
            }
        }
    }
}`,
  },
  rustWithEncapsulation2: {
    title: 'カプセル化あり(2)',
    program: `use curve::CurveTurtle;

fn main() {
    let mut c = CurveTurtle::new(<0-4>, <0-4>);
    c.draw(<1-3>);
}

mod curve {
    pub struct CurveTurtle {
        t: Turtle,
    }

    impl CurveTurtle {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
            }
        }

        pub fn draw(&mut self, speed: i32) {
            self.draw_line(speed);
            self.t.右を向く();
            self.draw_line(speed);
        }

        // pubを付けないメソッドも、このmodの外から使えない。
        fn draw_line(&mut self, speed: i32) {
            for _ in 0..speed {
                self.t.前に進む();
            }
        }
    }
}`,
  },
  rustWithEncapsulation4: {
    title: 'カプセル化あり(3)',
    program: `use walker::Walker;

fn main() {
    let mut w = Walker::new(<0-7>, 0);
    w.set_speed(<2-4>);
    w.move_forward();
    w.set_speed(-1);
    w.move_forward();
    w.set_speed(99);
    w.move_forward();
}

mod walker {
    pub struct Walker {
        t: Turtle,
        speed: i32,
    }

    impl Walker {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                speed: 1,
            }
        }

        pub fn set_speed(&mut self, speed: i32) {
            if speed < 0 {
                self.speed = 0;
            } else if speed > 3 {
                self.speed = 3;
            } else {
                self.speed = speed;
            }
        }

        pub fn move_forward(&mut self) {
            for _ in 0..self.speed {
                self.t.前に進む();
            }
        }
    }
}`,
  },
  rustWithEncapsulation5: {
    title: 'カプセル化あり(4)',
    program: `use walker::Walker;

fn main() {
    let mut w = Walker::new(<0-7>, 0, 3);
    w.move_forward();
    w.change_speed(-2);
    w.move_forward();
    w.change_speed(<1-5>);
    w.move_forward();
}

mod walker {
    pub struct Walker {
        t: Turtle,
        speed: i32,
    }

    impl Walker {
        pub fn new(x: i32, y: i32, speed: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                speed,
            }
        }

        pub fn move_forward(&mut self) {
            // abs()は、絶対値を返す。
            for _ in 0..self.speed.abs() {
                self.t.前に進む();
            }
        }

        pub fn change_speed(&mut self, speed: i32) {
            if self.speed * speed < 0 {
                self.t.右を向く();
                self.t.右を向く();
            }
            self.speed = speed;
        }
    }
}`,
  },
  rustWithEncapsulation6: {
    title: 'カプセル化あり(5)',
    program: `use walker::Walker;

fn main() {
    let mut w = Walker::new(<0-7>, 3);
    w.move_forward();
    w.move_forward();
    w.teleport(<0-7>, <0-6>);
    w.move_forward();
}

mod walker {
    pub struct Walker {
        t: Turtle,
    }

    impl Walker {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
            }
        }

        pub fn move_forward(&mut self) {
            self.t.前に進む();
        }

        pub fn teleport(&mut self, x: i32, y: i32) {
            // フィールドを上書きすると、元の亀は消える。
            self.t = Turtle::new(x, y);
        }
    }
}`,
  },
  rustChallengeII3RejectRequest: {
    title: '範囲外の設定を受け付けない',
    program: `use vault::Vault;

fn main() {
    let mut v = Vault::new(<0-5>, <1-5>);
    v.set_amount(2);
    v.advance();
    v.set_amount(<4-7>);
    v.advance();
    v.set_amount(0);
    v.advance();
}

mod vault {
    pub struct Vault {
        t: Turtle,
        amount: i32,
    }

    impl Vault {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                amount: 1,
            }
        }

        pub fn set_amount(&mut self, value: i32) {
            if value >= 0 && value <= 2 {
                self.amount = value;
            }
        }

        pub fn advance(&mut self) {
            if self.amount == 2 {
                self.t.前に進む();
            }
            self.t.右を向く();
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII3SpendRequest: {
    title: 'まとめて使える残り回数',
    program: `use vault::Vault;

fn main() {
    let mut v = Vault::new(<0-6>, <1-6>);
    v.spend(2);
    v.spend(2);
    v.spend(1);
    v.spend(1);
}

mod vault {
    pub struct Vault {
        t: Turtle,
        left: i32,
    }

    impl Vault {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                left: 3,
            }
        }

        pub fn spend(&mut self, requested: i32) {
            if requested <= self.left {
                self.left -= requested;
                self.t.前に進む();
            }
            self.t.右を向く();
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII3ToggleMode: {
    title: '公開メソッドで方向モードを切り替える',
    program: `use vault::Vault;

fn main() {
    let mut v = Vault::new(<0-5>, <2-5>);
    v.advance();
    v.toggle();
    v.advance();
    v.advance();
    v.toggle();
    v.advance();
}

mod vault {
    pub struct Vault {
        t: Turtle,
        right: bool,
    }

    impl Vault {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                right: true,
            }
        }

        pub fn toggle(&mut self) {
            self.right = !self.right;
        }

        pub fn advance(&mut self) {
            if self.right {
                self.t.右を向く();
            } else {
                self.t.左を向く();
            }
            self.t.前に進む();
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII3ResetCounter: {
    title: '位置を戻さずカウンタだけ戻す',
    program: `use vault::Vault;

fn main() {
    let mut v = Vault::new(<0-5>, <1-6>);
    v.pulse();
    v.pulse();
    v.reset();
    v.pulse();
}

mod vault {
    pub struct Vault {
        t: Turtle,
        count: i32,
    }

    impl Vault {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                count: 0,
            }
        }

        pub fn reset(&mut self) {
            self.count = 0;
        }

        pub fn pulse(&mut self) {
            self.count += 1;
            if self.count == 1 {
                self.t.右を向く();
            }
            self.t.前に進む();
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII3SavedGetter: {
    title: '取得した数と現在の数',
    program: `use vault::Vault;

fn main() {
    let mut v = Vault::new(<0-5>, <1-4>);
    let saved = v.count();
    v.increase();
    v.choose(saved);
    v.increase();
    let current = v.count();
    v.choose(current);
}

mod vault {
    pub struct Vault {
        t: Turtle,
        count: i32,
    }

    impl Vault {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                count: 1,
            }
        }

        pub fn count(&self) -> i32 {
            self.count
        }

        pub fn increase(&mut self) {
            self.count += 1;
            self.t.前に進む();
        }

        pub fn choose(&mut self, saved: i32) {
            if saved < self.count {
                self.t.右を向く();
            } else {
                self.t.左を向く();
            }
            self.t.前に進む();
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII3TransferCredit: {
    title: '取り出した値を別の操作へ渡す',
    program: `use vault::Vault;

fn main() {
    let mut v = Vault::new(<1-6>, <1-6>);
    let taken = v.withdraw();
    v.mark();
    v.deposit(taken);
    v.mark();
    v.mark();
}

mod vault {
    pub struct Vault {
        t: Turtle,
        credit: i32,
    }

    impl Vault {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
                credit: 2,
            }
        }

        pub fn withdraw(&mut self) -> i32 {
            let old = self.credit;
            self.credit = 0;
            old
        }

        pub fn deposit(&mut self, value: i32) {
            self.credit += value;
        }

        pub fn mark(&mut self) {
            if self.credit > 1 {
                self.t.前に進む();
            }
            self.t.左を向く();
        }
    }
}`,
    generation: generation.modifiers,
  },
  rustChallengeII3AcceptedOrNot: {
    title: '受け付けたかどうかを返す',
    program: `use vault::Vault;

fn main() {
    let mut v = Vault::new(<0-4>, <0-4>);
    for step in 1..=3 {
        if v.advance(step) {
            v.turn();
        }
    }
    v.advance(1);
}

mod vault {
    pub struct Vault {
        t: Turtle,
    }

    impl Vault {
        pub fn new(x: i32, y: i32) -> Self {
            Self {
                t: Turtle::new(x, y),
            }
        }

        pub fn advance(&mut self, steps: i32) -> bool {
            if steps > 2 {
                return false;
            }
            for _ in 0..steps {
                self.t.前に進む();
            }
            true
        }

        pub fn turn(&mut self) {
            self.t.右を向く();
        }
    }
}`,
    generation: generation.modifiers,
  },
} as const satisfies Record<string, Problem>;
