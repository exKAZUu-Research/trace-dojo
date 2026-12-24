import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptEncapsulation: {
    title: 'カプセル化(1)',
    program: `class MyTurtle {
  // private は型チェックでクラスの外からの使用を禁じるだけで、実行時に値を隠すわけではない。
  private t: Turtle = new Turtle(<1-4>, 0);
  private speed: number = 1;

  public moveForward(): void {
    for (let i = 0; i < this.speed; i++) {
      this.t.前に進む();
    }
  }

  public changeSpeed(speed: number): void {
    this.speed = speed;
  }
}

const t = new MyTurtle();
t.moveForward();
t.changeSpeed(<2-5>);
t.moveForward();`,
  },
  typescriptWithoutEncapsulation: {
    title: 'カプセル化なし(1)',
    program: `function drawSquare(t: Turtle, size: number): void {
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < size - 1; j++) {
      t.前に進む();
    }
    t.左を向く();
  }
}

const t = new Turtle(<4-7>, <1-4>);
drawSquare(t, 3);
drawSquare(t, 2);`,
  },
  typescriptWithEncapsulation: {
    title: 'カプセル化あり(1)',
    program: `class SquareTurtle {
  private readonly t: Turtle = new Turtle(<2-5>, <3-6>);

  public draw(size: number): void {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < size - 1; j++) {
        this.t.後に戻る();
      }
      this.t.右を向く();
    }
  }
}

const t = new SquareTurtle();
t.draw(2);
t.draw(3);`,
  },
  typescriptWithoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `function drawCurve(t: Turtle, speed: number): void {
  drawLine(t, speed);
  t.左を向く();
  drawLine(t, speed);
}

function drawLine(t: Turtle, speed: number): void {
  for (let i = 0; i < speed; i++) {
    t.前に進む();
  }
}

const t = new Turtle(<4-7>, <0-3>);
drawCurve(t, 3);`,
  },
  typescriptWithEncapsulation2: {
    title: 'カプセル化あり(2)',
    program: `class CurveTurtle {
  private readonly t: Turtle = new Turtle(<0-3>, <4-7>);

  public draw(speed: number): void {
    this.drawLine(speed);
    this.t.左を向く();
    this.drawLine(speed);
  }

  // private なメソッドをクラスの外から呼ぶと型チェックでエラーになる。
  private drawLine(speed: number): void {
    for (let i = 0; i < speed; i++) {
      this.t.後に戻る();
    }
  }
}

const t = new CurveTurtle();
t.draw(2);`,
  },
  typescriptWithEncapsulation3: {
    title: 'カプセル化あり(3)',
    program: `class MyTurtle {
  private readonly t: Turtle;
  private readonly _speed: number;

  constructor(x: number, y: number, speed: number) {
    this.t = new Turtle(x, y);
    this._speed = speed;
  }

  public get speed(): number {
    return this._speed;
  }

  public moveForward(): void {
    for (let i = 0; i < this._speed; i++) {
      this.t.前に進む();
    }
  }
}

let t = new MyTurtle(<4-7>, 0, 1);
t.moveForward();
t.moveForward();
// 参照されなくなった亀は、盤面から消えることとする。
t = new MyTurtle(1, <1-4>, t.speed * 2);
t.moveForward();`,
  },
  typescriptWithEncapsulation4: {
    title: 'カプセル化あり(4)',
    program: `class MyTurtle {
  private readonly t: Turtle;
  private _speed: number = 0;

  constructor(x: number, y: number, speed: number) {
    this.t = new Turtle(x, y);
    this.speed = speed;
  }

  public get speed(): number {
    return this._speed;
  }

  public set speed(value: number) {
    if (value < 0) {
      this._speed = 0;
    } else if (value > 4) {
      this._speed = 4;
    } else {
      this._speed = value;
    }
  }

  public moveForward(): void {
    for (let i = 0; i < this._speed; i++) {
      this.t.前に進む();
    }
  }

  public moveBackward(): void {
    for (let i = 0; i < this._speed; i++) {
      this.t.後に戻る();
    }
  }
}

const t = new MyTurtle(<3-6>, 6, 3);
t.moveBackward();
t.speed = t.speed * 2 - 4;
t.moveBackward();
t.speed = -5;
t.moveBackward();
t.speed = 50;
t.moveForward();`,
  },
  typescriptWithEncapsulation5: {
    title: 'カプセル化あり(5)',
    program: `class MyTurtle {
  private readonly t: Turtle;
  private speed: number;

  constructor(x: number, y: number, speed: number) {
    this.t = new Turtle(x, y);
    this.speed = speed;
  }

  public moveForward(): void {
    // Math.abs(this.speed) は、this.speed の絶対値を返す。
    for (let i = 0; i < Math.abs(this.speed); i++) {
      this.t.前に進む();
    }
  }

  public changeSpeed(speed: number): void {
    if (this.speed * speed < 0) {
      this.t.左を向く();
      this.t.左を向く();
    }
    this.speed = speed;
  }
}

const t = new MyTurtle(<1-4>, 1, -2);
t.moveForward();
t.changeSpeed(3);
t.moveForward();
t.changeSpeed(-5);
t.moveForward();`,
  },
  typescriptWithEncapsulation6: {
    title: 'カプセル化あり(6)',
    program: `class MyTurtle {
  private t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  public moveForward(): void {
    this.t.前に進む();
  }

  public teleport(x: number, y: number): void {
    // 参照されなくなった元の亀は、盤面から消えることとする。
    this.t = new Turtle(x, y);
  }
}

const t = new MyTurtle(<0-3>, 1);
t.moveForward();
t.teleport(<4-7>, 3);
t.moveForward();
t.moveForward();
t.teleport(3, 2);`,
  },
  typescriptWithEncapsulation7: {
    title: 'カプセル化あり(7)',
    program: `class MyTurtle {
  private readonly t: Turtle;
  private operation: string;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
    this.operation = "B";
  }

  public setOperation(operation: string): void {
    this.operation = operation;
  }

  public operate(): void {
    for (let i = 0; i < this.operation.length; i++) {
      switch (this.operation.charAt(i)) {
        case "F":
          this.t.前に進む();
          break;
        case "B":
          this.t.後に戻る();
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

const t = new MyTurtle(<0-3>, <1-4>);
t.setOperation("FRFFL");
t.operate();
t.setOperation("XBL");
t.operate();`,
  },
  typescriptChallengeII3OnlyOneToThree: {
    title: '範囲を確かめるメソッド',
    program: `class Gate {
  private readonly t: Turtle = new Turtle(<3-6>, <3-5>);
  private amount: number = 2;

  public setAmount(value: number): void {
    if (1 <= value && value <= 3) {
      this.amount = value;
    }
  }

  public use(): void {
    if (this.amount === 3) {
      this.t.後に戻る();
    }
    this.t.左を向く();
  }
}

const g = new Gate();
g.setAmount(3);
g.use();
g.setAmount(5);
g.use();
g.setAmount(1);
g.use();
g.use();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3Wallet: {
    title: '残りを超える引数の判定',
    program: `class Wallet {
  private readonly t: Turtle = new Turtle(<3-6>, <1-3>);
  private left: number = 4;

  public spend(amount: number): void {
    if (amount <= this.left) {
      this.left -= amount;
      this.t.前に進む();
    }
    this.t.左を向く();
  }
}

const w = new Wallet();
w.spend(3);
w.spend(2);
w.spend(1);
w.spend(1);`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3FlipDirection: {
    title: '設定を切り替えるメソッド',
    program: `class Switch {
  private readonly t: Turtle = new Turtle(<2-5>, <2-4>);
  private left: boolean = true;

  public toggle(): void {
    this.left = !this.left;
  }

  public move(): void {
    if (this.left) {
      this.t.左を向く();
    } else {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

const s = new Switch();
s.move();
s.move();
s.toggle();
s.move();
s.toggle();
s.move();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3ResetOnlyCount: {
    title: '回数だけを初めに戻す',
    program: `class Pulse {
  private readonly t: Turtle = new Turtle(<3-6>, <1-3>);
  private count: number = 0;

  public reset(): void {
    this.count = 0;
  }

  public pulse(): void {
    this.count++;
    if (this.count === 2) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const p = new Pulse();
p.pulse();
p.pulse();
p.reset();
p.pulse();
p.pulse();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3OldReading: {
    title: '前に読み取った数と比べる',
    program: `class Meter {
  private readonly t: Turtle = new Turtle(<2-5>, <3-5>);
  private _count: number = 2;

  public get count(): number {
    return this._count;
  }

  public increase(): void {
    this._count++;
    this.t.後に戻る();
  }

  public choose(saved: number): void {
    if (saved < this._count) {
      this.t.左を向く();
    } else {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

const m = new Meter();
const saved = m.count;
m.increase();
m.choose(saved);
const current = m.count;
m.choose(current);
m.increase();
m.choose(saved);`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3TakeAndReturn: {
    title: '全部引き出して戻す',
    program: `class Purse {
  private readonly t: Turtle = new Turtle(<3-6>, <1-3>);
  private credit: number = 3;

  public withdraw(): number {
    const old = this.credit;
    this.credit = 0;
    return old;
  }

  public deposit(value: number): void {
    this.credit += value;
  }

  public mark(): void {
    if (this.credit > 2) {
      this.t.前に進む();
    }
    this.t.左を向く();
  }
}

const p = new Purse();
const taken = p.withdraw();
p.mark();
p.deposit(taken);
p.mark();
p.mark();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3NarrowOrWide: {
    title: '縦横の大きさで選ぶ動き',
    program: `class Frame {
  private readonly t: Turtle = new Turtle(<3-6>, <2-4>);
  private width: number = 2;
  private height: number = 2;

  public resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  public mark(): void {
    if (this.width < this.height) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const f = new Frame();
f.resize(1, 3);
f.mark();
f.resize(3, 1);
f.mark();
f.mark();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3EveryThird: {
    title: 'ためた回数で決まる動作',
    program: `class Collector {
  private readonly t: Turtle = new Turtle(<2-5>, <2-4>);
  private pending: number = 1;

  public request(): void {
    this.pending++;
    if (this.pending === 3) {
      this.t.左を向く();
      this.t.後に戻る();
      this.pending = 0;
    }
  }
}

const c = new Collector();
c.request();
c.request();
c.request();
c.request();
c.request();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3LowestLevel: {
    title: '下限と上限のある目盛り',
    program: `class Dial {
  private readonly t: Turtle = new Turtle(<3-6>, <1-3>);
  private level: number = 2;

  public raise(): void {
    if (this.level < 3) {
      this.level++;
    }
  }

  public lower(): void {
    if (this.level > 1) {
      this.level--;
    }
  }

  public mark(): void {
    if (this.level === 1) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const d = new Dial();
d.lower();
d.lower();
d.mark();
d.raise();
d.mark();
d.lower();
d.mark();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII3CountdownTicket: {
    title: '更新前の値を返すメソッド',
    program: `class Ticket {
  private readonly t: Turtle = new Turtle(<3-6>, <3-5>);
  private next: number = 3;

  public take(): number {
    const old = this.next;
    this.next--;
    return old;
  }

  public mark(value: number): void {
    if (value === this.next) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const k = new Ticket();
const first = k.take();
k.mark(first);
const second = k.take();
k.mark(second);
k.mark(second - 1);`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
