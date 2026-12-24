import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptStaticMethod1: {
    title: '静的メソッド(1)',
    program: `class Controller {
  static moveTwoSteps(t: Turtle): void {
    t.前に進む();
    t.前に進む();
  }
}

const t1 = new Turtle(<0-3>, <0-3>);
Controller.moveTwoSteps(t1);
const t2 = new Turtle(<3-7>, <2-5>);
Controller.moveTwoSteps(t2);`,
  },
  typescriptStaticMethod2: {
    title: '静的メソッド(2)',
    program: `class Controller {
  static moveTwoSteps(t: Turtle): void {
    t.前に進む();
    t.前に進む();
  }
}

const t1 = new Turtle(<0-3>, <0-3>);
const t2 = new Turtle(<3-7>, <1-5>);
Controller.moveTwoSteps(t1);
Controller.moveTwoSteps(t2);
t1.前に進む();`,
  },
  typescriptStaticMethod3: {
    title: '静的メソッド(3)',
    program: `class Controller {
  static drawSquare(t: Turtle, size: number): void {
    for (let i = 0; i < 4; i++) {
      Controller.drawLine(t, size - 1);
      t.右を向く();
    }
  }

  static drawLine(t: Turtle, n: number): void {
    for (let i = 0; i < n; i++) {
      t.前に進む();
    }
  }
}

const t1 = new Turtle(0, 0);
const t2 = new Turtle(1, 1);
Controller.drawSquare(t1, <4-6>);
const t3 = new Turtle(2, 2);
Controller.drawSquare(t2, <3-5>);
Controller.drawSquare(t3, <2-4>);`,
  },
  typescriptStaticProperty1: {
    title: '静的プロパティ(1)',
    program: `class Controller {
  static stepCount: number = 0;

  static moveTwoSteps(t: Turtle): void {
    t.前に進む();
    Controller.stepCount++;
    t.前に進む();
    Controller.stepCount++;
  }
}

const t1 = new Turtle(<0-3>, <0-3>);
Controller.moveTwoSteps(t1);
const t2 = new Turtle(<3-7>, <2-5>);
Controller.moveTwoSteps(t2);
const count = Controller.stepCount;`,
  },
  typescriptStaticProperty2: {
    title: '静的プロパティ(2)',
    program: `class Settings {
  public static speed: number = <2-4>;
}

class MyTurtle {
  private t: Turtle = new Turtle(<0-7>, 0);

  moveForward(): void {
    for (let i = 0; i < Settings.speed; i++) {
      this.t.前に進む();
    }
  }
}

const t1 = new MyTurtle();
t1.moveForward();
Settings.speed = <2-4>;
const t2 = new MyTurtle();
t1.moveForward();
t2.moveForward();`,
  },
  typescriptStaticProperty3: {
    title: '静的プロパティ(3)',
    program: `class Settings {
  public static speed: number = <2-4>;
}

class LineTurtle {
  private t: Turtle = new Turtle(0, <0-2>);

  drawLine(): void {
    for (let i = 0; i < Settings.speed; i++) {
      this.t.前に進む();
    }
  }
}

class SquareTurtle {
  private t: Turtle = new Turtle(<1-3>, 1);

  drawSquare(): void {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < Settings.speed; j++) {
        this.t.前に進む();
      }
      this.t.右を向く();
    }
  }
}

const t1 = new LineTurtle();
const t2 = new SquareTurtle();
t1.drawLine();
t2.drawSquare();
Settings.speed = <1-3>;
t1.drawLine();`,
  },
  typescriptStaticProperty4: {
    title: '静的プロパティ(4)',
    program: `class Settings {
  public static speed: number = <1-3>;
}

class AcceleratedTurtle {
  private t: Turtle = new Turtle(0, <0-2>);

  drawLine(): void {
    for (let i = 0; i < Settings.speed; i++) {
      this.t.前に進む();
    }
    Settings.speed++;
  }
}

class SquareTurtle {
  private t: Turtle = new Turtle(<1-4>, <0-4>);

  drawSquare(): void {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < Settings.speed; j++) {
        this.t.前に進む();
      }
      this.t.右を向く();
    }
  }
}

const t1 = new AcceleratedTurtle();
const t2 = new SquareTurtle();
t1.drawLine();
t2.drawSquare();
Settings.speed = <1-3>;
t1.drawLine();`,
  },
  typescriptStaticProperty5: {
    title: '静的プロパティ(5)',
    program: `class Settings {
  public static additionalSpeed: number = 0;
}

class SlowTurtle {
  private t: Turtle = new Turtle(<0-3>, <0-2>);
  private base: number = <1-3>;

  moveForward(): void {
    for (let i = 0; i < this.base + Settings.additionalSpeed; i++) {
      this.t.前に進む();
    }
  }
}

class FastTurtle {
  private t: Turtle = new Turtle(<3-7>, 0);
  private base: number = 2;

  moveForward(): void {
    for (let i = 0; i < this.base + Settings.additionalSpeed; i++) {
      this.t.前に進む();
    }
  }
}

const t1 = new SlowTurtle();
const t2 = new FastTurtle();
t1.moveForward();
t2.moveForward();
Settings.additionalSpeed++;
t1.moveForward();
t2.moveForward();`,
  },
  typescriptStaticProperty6: {
    title: '静的プロパティ(6)',
    program: `class Settings {
  public static additionalSpeed: number = 0;
}

class MyTurtle {
  private turtle: Turtle;
  public base: number;

  constructor(x: number, y: number) {
    this.turtle = new Turtle(x, y);
    this.base = 1;
  }

  moveForward(): void {
    for (let i = 0; i < this.base + Settings.additionalSpeed; i++) {
      this.turtle.前に進む();
    }
  }
}

const t1 = new MyTurtle(<0-3>, <0-3>);
const t2 = new MyTurtle(<3-7>, <0-4>);
t1.moveForward();
t2.moveForward();
t1.base++;
Settings.additionalSpeed++;
t1.moveForward();
t2.moveForward();`,
  },
  typescriptChallengeII4ConstructionTotal: {
    title: '作った後で共有の個数を読む',
    program: `class Shared {
  t: Turtle;
  static total: number = 0;

  constructor(x: number) {
    this.t = new Turtle(x, <0-6>);
    Shared.total++;
  }

  mark(): void {
    if (Shared.total === 2) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

const a = new Shared(<0-3>);
a.mark();
const b = new Shared(<4-6>);
a.mark();
b.mark();
b.t.左を向く();
b.t.前に進む();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4CommonBudget: {
    title: '二つのインスタンスで残りを分ける',
    program: `class Shared {
  t: Turtle;
  static left: number = 3;

  constructor(x: number) {
    this.t = new Turtle(x, <0-6>);
    this.t.右を向く();
  }

  use(): void {
    if (Shared.left > 0) {
      this.t.前に進む();
      Shared.left--;
    }
    this.t.左を向く();
  }
}

const a = new Shared(<0-3>);
const b = new Shared(<4-6>);
a.use();
b.use();
a.use();
b.use();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4DefaultSnapshot: {
    title: '共有の初期値をコピーした時点',
    program: `class Shared {
  t: Turtle;
  static defaultMode: number = 1;
  mode: number;

  constructor(x: number) {
    this.t = new Turtle(x, <1-7>);
    this.mode = Shared.defaultMode;
  }

  move(): void {
    if (this.mode === 1) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const a = new Shared(<3-6>);
Shared.defaultMode = 2;
const b = new Shared(<1-3>);
a.move();
b.move();
a.move();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4ResetShared: {
    title: '共有カウンタをリセットする',
    program: `class Shared {
  t: Turtle;
  static count: number = 0;

  constructor(x: number) {
    this.t = new Turtle(x, <0-6>);
    this.t.右を向く();
  }

  static reset(): void {
    Shared.count = 0;
  }

  act(): void {
    Shared.count++;
    if (Shared.count === 1) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const a = new Shared(<0-3>);
const b = new Shared(<4-6>);
a.act();
b.act();
Shared.reset();
b.act();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4PairUtility: {
    title: '二つの亀を静的メソッドへ渡す',
    program: `class Utility {
  static cross(first: Turtle, second: Turtle): void {
    first.右を向く();
    second.左を向く();
    first.前に進む();
    second.前に進む();
  }
}

const a = new Turtle(<0-3>, 4);
const b = new Turtle(<4-7>, <1-3>);
Utility.cross(a, b);
a.前に進む();
b.後に戻る();
Utility.cross(b, a);`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4SharedMode: {
    title: '一方が変えたモードをもう一方で使う',
    program: `class Shared {
  t: Turtle;
  static right: boolean = true;

  constructor(x: number) {
    this.t = new Turtle(x, <0-6>);
    this.t.前に進む();
  }

  flip(): void {
    Shared.right = !Shared.right;
  }

  move(): void {
    if (Shared.right) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const a = new Shared(<0-2>);
const b = new Shared(<4-7>);
a.move();
a.flip();
b.move();
b.flip();
a.move();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4LocalAndGlobal: {
    title: '個別の回数と全体の回数',
    program: `class Shared {
  t: Turtle;
  static total: number = 0;
  own: number;

  constructor(x: number) {
    this.t = new Turtle(x, <0-6>);
    this.own = 0;
  }

  act(): void {
    this.own++;
    Shared.total++;
    if (this.own === Shared.total) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

const a = new Shared(<0-3>);
const b = new Shared(<4-7>);
a.act();
b.act();
a.act();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4OffsetReturn: {
    title: '共有の差分を使った静的計算',
    program: `class Offset {
  static shift: number = 1;

  static position(origin: number): number {
    return origin + Offset.shift;
  }
}

const first = Offset.position(<0-3>);
const a = new Turtle(first, <0-6>);
Offset.shift = 2;
const second = Offset.position(<2-4>);
const b = new Turtle(second, <0-6>);
a.前に進む();
b.右を向く();
b.前に進む();
a.左を向く();
a.前に進む();
b.左を向く();
b.前に進む();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4IssuedNumber: {
    title: '生成順の番号をインスタンスへ保存',
    program: `class Shared {
  t: Turtle;
  static sequence: number = 0;
  number: number;

  constructor(x: number) {
    this.t = new Turtle(x, <1-7>);
    this.number = Shared.sequence;
    Shared.sequence++;
  }

  mark(): void {
    if (this.number === 0) {
      this.t.右を向く();
    } else {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const a = new Shared(<0-2>);
const b = new Shared(<4-7>);
a.mark();
b.mark();
a.mark();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII4ReadTiming: {
    title: '静的な値を保存してから更新',
    program: `class Shared {
  t: Turtle;
  static count: number = 1;

  constructor(x: number) {
    this.t = new Turtle(x, <0-6>);
    this.t.右を向く();
  }

  static increment(): void {
    Shared.count++;
  }

  compare(old: number): void {
    if (old < Shared.count) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const a = new Shared(<0-3>);
const b = new Shared(<3-6>);
const saved = Shared.count;
Shared.increment();
a.compare(saved);
b.compare(Shared.count);
Shared.increment();
b.compare(saved);`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
