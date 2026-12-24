import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptInheritance1: {
    title: '継承(1)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-5>, <0-5>);

  drawLine(): void {
    this.t.前に進む();
    this.t.前に進む();
  }
}

class CurveTurtle extends MyTurtle {
  drawCurve(): void {
    this.drawLine();
    this.t.右を向く();
    this.drawLine();
  }
}

const t = new CurveTurtle();
t.drawCurve();`,
  },
  typescriptInheritance2: {
    title: '継承(2)',
    program: `class MyTurtle {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  drawLine(): void {
    this.t.前に進む();
    this.t.前に進む();
  }
}

class CurveTurtle extends MyTurtle {
  constructor(p: number) {
    super(p, p);
  }

  drawCurve(): void {
    this.drawLine();
    this.t.右を向く();
    this.drawLine();
  }
}

const t = new CurveTurtle(<0-5>);
t.drawCurve();`,
  },
  typescriptInheritance3: {
    title: '継承(3)',
    program: `class MyTurtle {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  drawLine(): void {
    this.t.前に進む();
    this.t.前に進む();
  }
}

class CurveTurtle extends MyTurtle {
  constructor(p: number) {
    super(p + 1, p + <0-3>);
  }

  drawCurve(): void {
    this.drawLine();
    this.t.右を向く();
    this.drawLine();
  }
}

const t = new CurveTurtle(<0-2>);
t.drawCurve();
t.drawLine();`,
  },
  typescriptInheritance4: {
    title: '継承(4)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-5>, <0-5>);

  drawLine(): void {
    this.t.前に進む();
    this.t.前に進む();
  }
}

class CurveTurtle extends MyTurtle {
  drawCurve(): void {
    this.drawLine();
    this.t.右を向く();
    this.drawLine();
  }
}

class SquareTurtle extends CurveTurtle {
  drawSquare(): void {
    this.drawCurve();
    this.t.右を向く();
    this.drawCurve();
  }
}

const t = new SquareTurtle();
t.drawSquare();`,
  },
  typescriptOverride1: {
    title: 'オーバーライド(1)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-7>, <0-4>);

  drawLine(): void {
    for (let i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }

  length(): number {
    return 2;
  }
}

class FastTurtle extends MyTurtle {
  override length(): number {
    return 3;
  }
}

const t = new FastTurtle();
t.drawLine();`,
  },
  typescriptOverride2: {
    title: 'オーバーライド(2)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-7>, <0-3>);

  drawLine(): void {
    for (let i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }

  length(): number {
    return 2;
  }
}

class FastTurtle extends MyTurtle {
  override length(): number {
    // 親クラス (MyTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}

class SuperFastTurtle extends FastTurtle {
  override length(): number {
    // 親クラス (FastTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}

const t = new SuperFastTurtle();
t.drawLine();`,
  },
  typescriptOverride3: {
    title: 'オーバーライド(3)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-4>, <0-4>);

  draw(): void {
    for (let i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }

  length(): number {
    return 2;
  }
}

class FastCurveTurtle extends MyTurtle {
  override draw(): void {
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
    this.t.右を向く();
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
  }

  override length(): number {
    // 親クラス (MyTurtle) の length() を呼び出す。
    return super.length() + 1;
  }
}

const t = new FastCurveTurtle();
t.draw();`,
  },
  typescriptPolymorphism1: {
    title: 'ポリモルフィズム(1)',
    program: `interface LineDrawer {
  drawLine(): void;
}

class MyTurtle implements LineDrawer {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  drawLine(): void {
    for (let i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }

  length(): number {
    return 2;
  }
}

class FastTurtle extends MyTurtle {
  constructor(p: number) {
    super(p, p);
  }

  override length(): number {
    return 3;
  }
}

const ts: LineDrawer[] = [new MyTurtle(<4-7>, <0-5>), new FastTurtle(<0-4>)];
for (let i = 0; i < ts.length; i++) {
  ts[i].drawLine();
}`,
  },
  typescriptPolymorphism2: {
    title: 'ポリモルフィズム(2)',
    program: `abstract class MyTurtle {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  draw(): void {
    for (let i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }

  // 抽象メソッドの中身は、継承したクラスで書く。
  abstract length(): number;
}

class FastTurtle extends MyTurtle {
  constructor(p: number) {
    super(p, p);
  }

  override length(): number {
    return 3;
  }
}

class CurveTurtle extends MyTurtle {
  constructor(p: number) {
    super(p, p + 1);
  }

  override draw(): void {
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
    this.t.右を向く();
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
  }

  override length(): number {
    return 2;
  }
}

const ts: MyTurtle[] = [new FastTurtle(<0-2>), new CurveTurtle(<2-4>)];
for (let i = 0; i < ts.length; i++) {
  ts[i].draw();
}`,
  },
  typescriptPolymorphism3: {
    title: 'ポリモルフィズム(3)',
    program: `class MyTurtle {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  draw(): void {
    for (let i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }

  length(): number {
    return 2;
  }
}

class FastTurtle extends MyTurtle {
  constructor(p: number) {
    super(p, p);
  }

  override length(): number {
    return 3;
  }
}

class CurveTurtle extends MyTurtle {
  constructor(p: number) {
    super(p, p + 1);
  }

  override draw(): void {
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
    this.t.右を向く();
    // 親クラス (MyTurtle) の draw() を呼び出す。
    super.draw();
  }
}

const ts: MyTurtle[] = [new MyTurtle(<0-5>, 0), new FastTurtle(3), new CurveTurtle(2)];
for (let i = 0; i < ts.length; i++) {
  ts[i].draw();
  ts[i].t.右を向く();
  ts[i].draw();
}`,
  },
  typescriptChallengeII5ProtectedCounter: {
    title: '継承した状態を子クラスから変える',
    program: `class Base {
  protected t: Turtle;
  protected count: number;

  constructor() {
    this.t = new Turtle(<0-6>, <0-6>);
    this.count = 0;
  }

  act(): void {
    this.count++;
    if (this.count > 2) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

class Boost extends Base {
  boost(): void {
    this.count += 2;
  }
}

const b = new Boost();
b.act();
b.boost();
b.act();
b.act();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5ReverseOrder: {
    title: '移動と回転の順をオーバーライドする',
    program: `class Base {
  t: Turtle;

  constructor(x: number) {
    this.t = new Turtle(x, <1-6>);
  }

  act(): void {
    this.t.右を向く();
    this.t.前に進む();
  }
}

class Reverse extends Base {
  override act(): void {
    this.t.前に進む();
    this.t.右を向く();
  }
}

const a = new Base(<0-3>);
const b: Base = new Reverse(<4-6>);
a.act();
b.act();
a.act();
b.act();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5SuperSuffix: {
    title: '親の動作の後で一歩戻る',
    program: `class Base {
  t: Turtle;

  constructor() {
    this.t = new Turtle(<0-6>, <0-5>);
  }

  act(): void {
    this.t.前に進む();
    this.t.右を向く();
    this.t.前に進む();
  }
}

class Returner extends Base {
  override act(): void {
    super.act();
    this.t.後に戻る();
  }
}

const a: Base = new Returner();
a.act();
a.t.左を向く();
a.act();
a.t.前に進む();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5ConstructorTransform: {
    title: '親へ渡す値を子で変える',
    program: `class Base {
  t: Turtle;
  mode: number;

  constructor(value: number) {
    this.t = new Turtle(<0-6>, <0-5>);
    this.mode = value;
  }

  act(): void {
    if (this.mode === 2) {
      this.t.右を向く();
    }
    this.t.前に進む();
    this.mode--;
  }
}

class Shifted extends Base {
  constructor(value: number) {
    super(value + 1);
    this.mode++;
  }
}

const a = new Shifted(1);
a.act();
a.act();
a.t.左を向く();
a.act();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5TemplateDispatch: {
    title: '親の組み合わせ動作から子を呼ぶ',
    program: `abstract class Base {
  t: Turtle;
  count: number;

  constructor() {
    this.t = new Turtle(<0-5>, <0-6>);
    this.count = 0;
  }

  abstract unit(): void;

  pair(): void {
    this.unit();
    this.unit();
  }
}

class Alternating extends Base {
  override unit(): void {
    this.count++;
    if (this.count % 2 === 0) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

const a: Base = new Alternating();
a.pair();
a.pair();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5ReboundBase: {
    title: '同じ親型の名前で異なる子を呼ぶ',
    program: `class Base {
  t: Turtle;

  constructor(x: number) {
    this.t = new Turtle(x, <1-6>);
  }

  act(): void {
    this.t.前に進む();
  }
}

class Left extends Base {
  override act(): void {
    this.t.左を向く();
    this.t.前に進む();
  }
}

class Right extends Base {
  override act(): void {
    this.t.前に進む();
    this.t.右を向く();
  }
}

const a = new Left(<1-3>);
const b = new Right(<3-6>);
let selected: Base = a;
selected.act();
selected = b;
selected.act();
selected = a;
selected.act();
b.act();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5ArrayDispatch: {
    title: '配列から選んだ子の動作',
    program: `class Base {
  t: Turtle;

  constructor(x: number) {
    this.t = new Turtle(x, <1-7>);
  }

  act(): void {
    this.t.前に進む();
  }
}

class Corner extends Base {
  override act(): void {
    this.t.右を向く();
    this.t.前に進む();
    this.t.左を向く();
  }
}

class Retreat extends Base {
  override act(): void {
    this.t.後に戻る();
    this.t.左を向く();
  }
}

const a: Base = new Corner(<0-3>);
const b: Base = new Retreat(<3-6>);
const choices: Base[] = [b, a];
const first = choices[0];
const second = choices[1];
first.act();
second.act();
first.act();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5MixedHelpers: {
    title: '継承する補助動作と上書きする補助動作',
    program: `class Base {
  t: Turtle;

  constructor() {
    this.t = new Turtle(<0-7>, <0-3>);
  }

  first(): void {
    this.t.前に進む();
    this.t.右を向く();
  }

  second(): void {
    this.t.前に進む();
  }

  draw(): void {
    this.first();
    this.second();
  }
}

class Changed extends Base {
  override second(): void {
    this.t.左を向く();
    this.t.前に進む();
  }
}

const a: Base = new Changed();
a.draw();
a.draw();
a.t.右を向く();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5SuperChain: {
    title: '三段階のsuper呼び出し',
    program: `class Base {
  t: Turtle;

  constructor() {
    this.t = new Turtle(<0-5>, <0-6>);
  }

  act(): void {
    this.t.前に進む();
    this.t.右を向く();
  }
}

class Middle extends Base {
  override act(): void {
    super.act();
    this.t.前に進む();
  }
}

class Last extends Middle {
  override act(): void {
    super.act();
    this.t.左を向く();
  }
}

const a: Base = new Last();
a.act();
a.t.右を向く();
a.act();
a.t.後に戻る();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII5StateOverride: {
    title: '状態によって親の動作を選ぶ',
    program: `class Base {
  t: Turtle;
  count: number;

  constructor() {
    this.t = new Turtle(<0-5>, <0-6>);
    this.count = 0;
  }

  act(): void {
    this.t.前に進む();
  }
}

class Alternating extends Base {
  override act(): void {
    this.count++;
    if (this.count % 2 === 1) {
      super.act();
    } else {
      this.t.右を向く();
      this.t.前に進む();
    }
  }
}

const a: Base = new Alternating();
a.act();
a.act();
a.act();
a.act();`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
