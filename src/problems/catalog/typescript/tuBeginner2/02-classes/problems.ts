import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptMakeClass1: {
    title: 'クラスを作ろう(1)',
    program: `class MyTurtle {
  t = new Turtle(<1-4>, <0-3>);
  speed = 1;

  moveForward(): void {
    for (let i = 0; i < this.speed; i++) {
      this.t.前に進む();
    }
  }
}

const t = new MyTurtle();
t.moveForward();
t.speed = 2;
t.moveForward();`,
  },
  typescriptMakeClass2: {
    title: 'クラスを作ろう(2)',
    program: `class MyTurtle {
  t = new Turtle(<4-7>, <0-2>);
  speed = 2;

  moveDiagonally(): void {
    for (let i = 0; i < this.speed; i++) {
      this.t.前に進む();
      this.t.左を向く();
      this.t.前に進む();
      this.t.右を向く();
    }
  }
}

const t = new MyTurtle();
t.moveDiagonally();
t.speed = 1;
t.moveDiagonally();`,
  },
  typescriptMakeClass3: {
    title: 'クラスを作ろう(3)',
    program: `class MyTurtle {
  t = new Turtle(<5-7>, <0-3>);
  size = 4;

  drawSquare(): void {
    for (let i = 0; i < this.size * 4; i++) {
      if (i % this.size === this.size - 1) {
        this.t.左を向く();
      } else {
        this.t.前に進む();
      }
    }
  }
}

const t = new MyTurtle();
t.drawSquare();
t.size = 2;
t.drawSquare();`,
  },
  typescriptMakeClass4: {
    title: 'クラスを作ろう(4)',
    program: `class MyTurtle {
  fast = new Turtle(<0-2>, 6);
  slow = new Turtle(<4-7>, 0);
  speed = 1;

  move(): void {
    for (let i = 0; i < this.speed; i++) {
      this.fast.後に戻る();
      this.fast.後に戻る();
      this.slow.前に進む();
    }
  }

  turnLeft(): void {
    this.fast.左を向く();
    this.slow.左を向く();
  }
}

const t = new MyTurtle();
t.move();
t.speed = 2;
t.turnLeft();
t.move();`,
  },
  typescriptMakeClass5: {
    title: 'クラスを作ろう(5)',
    program: `class MyTurtle {
  t = new Turtle(<4-7>, <0-3>);
  operation = "FLFFR";

  operate(): void {
    for (let i = 0; i < this.operation.length; i++) {
      switch (this.operation[i]) {
        case "F":
          this.t.前に進む();
          break;
        case "R":
          this.t.右を向く();
          break;
        case "L":
          this.t.左を向く();
          break;
      }
    }
  }
}

const t = new MyTurtle();
t.operate();
t.operation = "FFRFFL";
t.operate();`,
  },
  typescriptMakeClass6: {
    title: 'クラスを作ろう(6)',
    program: `class MyTurtle {
  t = new Turtle(<4-7>, <0-3>);
  speed = 3;

  moveForward(): void {
    for (let i = 0; i < this.speed; i++) {
      this.t.前に進む();
    }
    this.speed--;
  }

  turnRight(): void {
    this.t.右を向く();
  }

  turnLeft(): void {
    this.t.左を向く();
  }
}

const t = new MyTurtle();
t.turnLeft();
t.moveForward();
t.turnRight();
t.moveForward();
t.moveForward();`,
  },
  typescriptConstructor1: {
    title: 'コンストラクタ(1)',
    program: `class MyTurtle {
  t: Turtle;
  speed: number;

  constructor(x: number, y: number, speed: number) {
    this.t = new Turtle(x, y);
    this.speed = speed;
  }

  moveBackward(): void {
    for (let i = 0; i < this.speed; i++) {
      this.t.後に戻る();
    }
  }
}

const t = new MyTurtle(<3-6>, 6, <2-4>);
t.moveBackward();
t.speed = 1;
t.moveBackward();`,
  },
  typescriptConstructor2: {
    title: 'コンストラクタ(2)',
    program: `class MyTurtle {
  t: Turtle;
  operation: string;

  constructor(x: number, y: number, operation: string) {
    this.t = new Turtle(x, y);
    this.operation = operation;
  }

  operate(): void {
    for (let i = 0; i < this.operation.length; i++) {
      switch (this.operation[i]) {
        case "F":
          this.t.前に進む();
          break;
        case "R":
          this.t.右を向く();
          break;
        case "L":
          this.t.左を向く();
          break;
      }
    }
  }
}

const t = new MyTurtle(<4-7>, <0-3>, "FLFRFFF");
t.operate();`,
  },
  typescriptConstructor3: {
    title: 'コンストラクタ(3)',
    program: `class MyTurtle {
  t: Turtle;
  speed: number;

  constructor(speed: number) {
    this.t = new Turtle(<0-5>, <0-4>);
    this.speed = speed;
  }

  moveForward(): void {
    for (let i = 0; i < this.speed; i++) {
      this.t.前に進む();
    }
    this.speed--;
  }

  turnRight(): void {
    this.t.右を向く();
  }

  turnLeft(): void {
    this.t.左を向く();
  }
}

const t = new MyTurtle(2);
t.moveForward();
t.turnRight();
t.moveForward();
t.moveForward();
t.turnLeft();`,
  },
  typescriptConstructor4: {
    title: 'コンストラクタ(4)',
    program: `class TurtleMover {
  t: Turtle;

  constructor(t: Turtle) {
    this.t = t;
  }

  moveSquare(size: number): void {
    for (let i = 0; i < size * 4; i++) {
      if (i % size === size - 1) {
        this.t.左を向く();
      } else {
        this.t.前に進む();
      }
    }
  }
}

const t1 = new Turtle(5, 3);
const t2 = new Turtle(6, 0);
const mover = new TurtleMover(t1);
mover.moveSquare(2);
mover.t = new Turtle(<2-5>, 3);
mover.moveSquare(3);
mover.t = t2; // 参照されなくなった亀は、盤面から消えることとする。
mover.moveSquare(3);`,
  },
  typescriptChallengeII2LimitedRetreat: {
    title: '動ける回数の上限',
    program: `class Budget {
  t: Turtle;
  remaining: number;

  constructor(amount: number) {
    this.t = new Turtle(<3-6>, <3-5>);
    this.remaining = amount;
  }

  use(): void {
    if (this.remaining > 0) {
      this.t.後に戻る();
      this.remaining--;
    }
  }
}

const b = new Budget(2);
b.use();
b.t.左を向く();
b.use();
b.use();
b.t.右を向く();
b.t.前に進む();`,
    generation: generation.objects,
  },
  typescriptChallengeII2ReadyToGo: {
    title: 'コンストラクタからのメソッド呼び出し',
    program: `class Compass {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
    this.t.左を向く();
    this.t.前に進む();
  }

  advance(): void {
    this.t.前に進む();
    this.t.右を向く();
  }
}

const c = new Compass(<4-6>, <1-4>);
c.advance();
c.t.右を向く();
c.advance();
c.t.後に戻る();
c.advance();`,
    generation: generation.objects,
  },
  typescriptChallengeII2SeparateCounts: {
    title: '亀ごとに数える回数',
    program: `class Counter {
  t: Turtle;
  count: number;

  constructor(x: number) {
    this.t = new Turtle(x, 5);
    this.count = 0;
  }

  tick(): void {
    this.count++;
    if (this.count === 3) {
      this.t.左を向く();
    }
    this.t.後に戻る();
  }
}

const a = new Counter(<1-3>);
const b = new Counter(<4-6>);
a.tick();
a.tick();
b.tick();
a.tick();
b.t.左を向く();`,
    generation: generation.objects,
  },
  typescriptChallengeII2SizeAndThisSize: {
    title: 'size と this.size',
    program: `class Memory {
  t: Turtle;
  size: number;

  constructor(size: number) {
    this.t = new Turtle(<3-6>, <1-3>);
    this.size = size;
  }

  store(size: number): void {
    size += this.size;
    this.size = size - 2;
    if (size > 2) {
      this.t.前に進む();
    }
  }
}

const m = new Memory(1);
m.store(3);
m.t.左を向く();
m.store(0);
m.t.右を向く();
m.store(3);
m.t.後に戻る();`,
    generation: generation.objects,
  },
  typescriptChallengeII2BorrowedTurtle: {
    title: '同じ亀を内と外から操る',
    program: `class Partner {
  partner: Turtle;

  constructor(source: Turtle) {
    this.partner = source;
  }

  corner(): void {
    this.partner.左を向く();
    this.partner.前に進む();
    this.partner.右を向く();
  }
}

const t = new Turtle(<3-6>, <2-4>);
const p = new Partner(t);
t.後に戻る();
p.corner();
t.前に進む();
p.corner();
t.右を向く();
t.前に進む();`,
    generation: generation.objects,
  },
  typescriptChallengeII2OneCallLate: {
    title: '前回の引数を覚えるフィールド',
    program: `class Delayed {
  t: Turtle;
  previous: number;

  constructor() {
    this.t = new Turtle(<3-6>, <3-5>);
    this.previous = 0;
  }

  request(value: number): void {
    if (this.previous > 0) {
      this.t.後に戻る();
    }
    this.previous = value;
  }
}

const d = new Delayed();
d.request(2);
d.t.左を向く();
d.request(0);
d.t.左を向く();
d.request(1);
d.request(0);
d.t.右を向く();
d.t.前に進む();`,
    generation: generation.objects,
  },
  typescriptChallengeII2TurnSwitch: {
    title: '条件になる真偽値フィールド',
    program: `class Signal {
  t: Turtle;
  turn: boolean;
  count: number;

  constructor() {
    this.t = new Turtle(<3-6>, <1-3>);
    this.turn = true;
    this.count = 0;
  }

  act(): void {
    if (this.turn) {
      this.t.左を向く();
    }
    this.t.前に進む();
    this.count++;
  }
}

const signal = new Signal();
signal.act();
signal.turn = false;
signal.act();
signal.turn = true;
signal.act();`,
    generation: generation.objects,
  },
  typescriptChallengeII2CombinedAllowance: {
    title: '引数から決まる残り回数',
    program: `class Allowance {
  t: Turtle;
  left: number;

  constructor(base: number, extra: number) {
    this.t = new Turtle(<2-5>, <2-4>);
    this.left = base + extra;
  }

  step(): void {
    if (this.left > 0) {
      this.left--;
      this.t.後に戻る();
    }
  }
}

const a = new Allowance(1, 1);
a.step();
a.t.左を向く();
a.step();
a.step();
a.t.左を向く();
a.t.前に進む();`,
    generation: generation.objects,
  },
  typescriptChallengeII2HandOver: {
    title: '次の亀へ引き継ぐ',
    program: `class Holder {
  t: Turtle;

  constructor(initial: Turtle) {
    this.t = initial;
  }

  stroke(): void {
    this.t.左を向く();
    this.t.前に進む();
  }
}

const a = new Turtle(<4-6>, 4);
const b = new Turtle(1, <1-3>);
const h = new Holder(a);
h.stroke();
h.t = b;
h.stroke();
a.右を向く();
a.前に進む();
h.stroke();`,
    generation: generation.objects,
  },
  typescriptChallengeII2MarkAndChoose: {
    title: '二つのメソッドが同じ数を使う',
    program: `class PairAction {
  t: Turtle;
  count: number;

  constructor() {
    this.t = new Turtle(<2-5>, <3-5>);
    this.count = 0;
  }

  run(): void {
    this.mark();
    this.choose();
  }

  mark(): void {
    this.count++;
    this.t.後に戻る();
  }

  choose(): void {
    if (this.count === 2) {
      this.t.左を向く();
    } else {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

const p = new PairAction();
p.run();
p.run();
p.t.前に進む();
p.t.左を向く();`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
