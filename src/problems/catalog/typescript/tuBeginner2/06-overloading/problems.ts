import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptBuiltIn1: {
    title: '組み込みオブジェクト(1)',
    program: `class MyTurtle {
  protected t: Turtle = new Turtle(<1-6>, <0-3>);

  drawLine(): void {
    for (let i = 0; i < this.length(); i++) {
      this.t.前に進む();
    }
  }

  protected length(): number {
    return 1;
  }
}

class FastTurtle extends MyTurtle {
  protected length(): number {
    // Math.floor(x) は、x 以下で最大の整数を返す。
    return Math.floor(9 / 2);
  }
}

const fast = new FastTurtle();
fast.drawLine();`,
  },
  typescriptBuiltIn2: {
    title: '組み込みオブジェクト(2)',
    program: `class LineTurtle {
  protected t: Turtle = new Turtle(<1-6>, 0);

  draw(): void {
    // Math.min(a, b) は、a と b のうち小さいほうを返す。
    for (let i = 0; i < Math.min(<2-4>, 3); i++) {
      this.forward();
    }
  }

  protected forward(): void {
    this.t.前に進む();
  }
}

class BoldLineTurtle extends LineTurtle {
  protected forward(): void {
    this.t.左を向く();
    this.t.前に進む();
    this.t.右を向く();
    this.t.前に進む();
    this.t.右を向く();
    this.t.前に進む();
    this.t.左を向く();
  }
}

const bold = new BoldLineTurtle();
bold.draw();`,
  },
  typescriptBuiltIn3: {
    title: '組み込みオブジェクト(3)',
    program: `// Math.max とは別の、自分で定義した関数。
function max(a: number, b: number): number {
  return a - b;
}

class LineTurtle {
  protected t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  draw(steps: number): void {
    for (let i = 0; i < steps; i++) {
      this.forward();
    }
  }

  protected forward(): void {
    this.t.前に進む();
  }
}

class LongLineTurtle extends LineTurtle {
  protected forward(): void {
    this.t.前に進む();
    this.t.前に進む();
  }
}

const turtles: LineTurtle[] = [new LineTurtle(<0-3>, 1), new LongLineTurtle(<4-7>, 1)];
turtles[0].draw(max(6, 3));
turtles[1].draw(Math.max(1, 2));`,
  },
  typescriptArgument1: {
    title: '引数の渡し方(1)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<3-7>, <1-4>);

  drawLine(steps: number = 2): void {
    for (let i = 0; i < steps; i++) {
      this.t.前に進む();
    }
  }
}

class CurveTurtle extends MyTurtle {
  drawCurve(): void {
    this.drawLine(3);
    this.t.左を向く();
    this.drawLine();
  }
}

const curve = new CurveTurtle();
curve.drawCurve();`,
  },
  typescriptArgument2: {
    title: '引数の渡し方(2)',
    program: `class MyTurtle {
  private t: Turtle = new Turtle(<2-6>, <0-3>);

  operate(...commands: string[]): void {
    for (const command of commands) {
      if (command === "up") {
        this.t.前に進む();
      } else if (command === "left") {
        this.t.左を向く();
        this.t.前に進む();
        this.t.右を向く();
      }
    }
  }
}

const m = new MyTurtle();
m.operate("up", "left");
m.operate();
m.operate("up", "up");`,
  },
  typescriptArgument3: {
    title: '引数の渡し方(3)',
    program: `function largest(a: number, b: number, c?: number): number {
  let result = a;
  if (b > result) {
    result = b;
  }
  if (c !== undefined && c > result) {
    result = c;
  }
  return result;
}

class MyTurtle {
  t: Turtle = new Turtle(<3-7>, <0-3>);

  drawLine(steps: number): void {
    for (let i = 0; i < steps; i++) {
      this.t.前に進む();
    }
  }
}

const m = new MyTurtle();
m.drawLine(largest(1, 4));
m.t.左を向く();
m.drawLine(largest(2, 1, 3));
m.t.左を向く();
m.drawLine(largest(3, 2));
m.t.左を向く();
m.drawLine(largest(1, 2, 2));
m.t.左を向く();`,
  },
  typescriptArgument4: {
    title: '引数の渡し方(4)',
    program: `function walk(t: Turtle, steps: number): void {
  while (steps > 0) {
    steps--;
    t.前に進む();
  }
  while (steps < 0) {
    steps++;
    t.後に戻る();
  }
}

function shorten(counts: number[]): void {
  counts[0]--;
}

const 亀 = new Turtle(<0-3>, <0-2>);
const counts: number[] = [5];
let steps = counts[0];
walk(亀, steps);
亀.右を向く();
shorten(counts);
walk(亀, counts[0]);
亀.左を向く();
walk(亀, -steps);
亀.右を向く();
walk(亀, -counts[0]);
亀.左を向く();
walk(亀, steps - counts[0]);`,
  },
  typescriptDefaultAndOverride1: {
    title: 'デフォルト引数とオーバーライド(1)',
    program: `class MyTurtle {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  drawLine(steps: number = 2): void {
    for (let i = 0; i < steps; i++) {
      this.t.前に進む();
    }
  }
}

class MyTurtle2 extends MyTurtle {
  drawLine(steps: number = 4): void {
    super.drawLine(steps);
  }
}

class MyTurtle3 extends MyTurtle {
  drawLine(steps: number = 3): void {
    super.drawLine(steps);
  }
}

const m2 = new MyTurtle2(<4-7>, 0);
m2.drawLine();
const m3 = new MyTurtle3(<3-6>, 0);
m3.drawLine();
const turtles: MyTurtle[] = [m2, m3];
for (const m of turtles) {
  m.t.左を向く();
  m.drawLine();
}`,
  },
  typescriptDefaultAndOverride2: {
    title: 'デフォルト引数とオーバーライド(2)',
    program: `class MyTurtle {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  drawLine(steps: number = 2): void {
    for (let i = 0; i < steps; i++) {
      this.t.前に進む();
    }
  }
}

class MyTurtle2 extends MyTurtle {
  drawLine(steps: number = 3): void {
    super.drawLine(steps);
  }
}

class MyTurtle3 extends MyTurtle {
  drawLine(steps: number = 4): void {
    super.drawLine(steps);
  }
}

const m2 = new MyTurtle2(<5-7>, <0-3>);
m2.drawLine(1);
const m3 = new MyTurtle3(4, 3);
m3.drawLine(2);
const turtles: MyTurtle[] = [m2, m3];
for (const m of turtles) {
  m.t.左を向く();
  m.drawLine();
}`,
  },
  typescriptDefaultAndOverride3: {
    title: 'デフォルト引数とオーバーライド(3)',
    program: `class MyTurtle {
  t: Turtle;

  constructor(x: number, y: number) {
    this.t = new Turtle(x, y);
  }

  drawLine(steps: number = 2): void {
    for (let i = 0; i < steps; i++) {
      this.t.前に進む();
    }
  }
}

class MyTurtle2 extends MyTurtle {
  drawLine(steps: number = 3): void {
    super.drawLine(steps);
  }
}

class MyTurtle3 extends MyTurtle2 {
  drawLine(steps: number = 3): void {
    // MyTurtle2 クラスの drawLine() を呼ぶ。
    super.drawLine(steps * 2);
  }
}

const m1 = new MyTurtle(2, <0-2>);
m1.drawLine(4);
const m2 = new MyTurtle2(<4-7>, 3);
m2.drawLine(3);
const m3 = new MyTurtle3(6, <0-2>);
m3.drawLine(1);
const turtles: MyTurtle[] = [m1, m2, m3];
for (const m of turtles) {
  m.t.左を向く();
  m.drawLine();
}`,
  },
  typescriptChallengeII6FieldAsDefault: {
    title: '省くとフィールドの値を使う',
    program: `class Dial {
  t: Turtle = new Turtle(<3-6>, 4);
  amount: number = 1;

  act(value: number = this.amount): void {
    if (value > 0) {
      this.t.後に戻る();
    }
    this.t.左を向く();
  }
}

const d = new Dial();
d.act();
d.amount = 0;
d.act();
d.act(1);
d.amount = 2;
d.act();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII6SkipWithUndefined: {
    title: 'undefinedを渡して前の引数を省く',
    program: `class Dial {
  t: Turtle = new Turtle(<2-5>, 3);
  count: number = 1;
  left: boolean = false;

  set(count: number = this.count, left: boolean = this.left): void {
    this.count = count;
    this.left = left;
  }

  move(): void {
    if (this.left) {
      this.t.左を向く();
    }
    if (this.count > 0) {
      this.t.前に進む();
    }
  }
}

const d = new Dial();
d.set(undefined, true);
d.move();
d.set(0);
d.move();
d.set(2, false);
d.move();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII6SecondIsOptional: {
    title: '二つ目は渡さなくてもよい',
    program: `class Dial {
  t: Turtle = new Turtle(<3-6>, 3);
  left: number = 0;
  right: number = 0;

  change(first: number, second?: number): void {
    this.left = first;
    if (second !== undefined) {
      this.right = second;
    }
  }

  move(): void {
    if (this.left < this.right) {
      this.t.左を向く();
    } else {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

const d = new Dial();
d.change(1, 2);
d.move();
d.change(3);
d.move();
d.change(0, 3);
d.move();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII6GivenOrSaved: {
    title: '渡した亀か、預けた亀か',
    program: `class Dial {
  saved: Turtle;

  constructor(initial: Turtle) {
    this.saved = initial;
  }

  draw(target: Turtle = this.saved): void {
    target.左を向く();
    target.前に進む();
  }
}

const a = new Turtle(<4-7>, 3);
const b = new Turtle(2, 1);
const d = new Dial(a);
d.draw();
d.draw(b);
a.後に戻る();
d.draw();
b.右を向く();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII6CopiedNumber: {
    title: '数は写し、配列は共有',
    program: `function useUp(n: number, counts: number[]): void {
  n--;
  counts[0]--;
}

const t = new Turtle(<2-5>, 1);
let n = 1;
const counts: number[] = [2];
useUp(n, counts);
for (let i = 0; i < n; i++) {
  t.前に進む();
}
t.左を向く();
for (let i = 0; i < counts[0]; i++) {
  t.前に進む();
}`,
    generation: generation.modifiers,
  },
  typescriptChallengeII6ChildDefault: {
    title: '子だけが省略できる引数',
    program: `class Parent {
  t: Turtle = new Turtle(<3-6>, 1);

  act(value: number): void {
    if (value > 0) {
      this.t.前に進む();
    }
    this.t.左を向く();
  }
}

class Child extends Parent {
  act(value: number = 0): void {
    super.act(value);
    this.t.前に進む();
  }
}

const d = new Child();
d.act(1);
d.act();
d.act(2);
d.t.右を向く();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII6ParentCallsChild: {
    title: '親が省いた引数は子が決める',
    program: `class Parent {
  t: Turtle = new Turtle(<0-3>, 2);

  act(value: number = 1): void {
    this.t.前に進む();
  }

  twice(): void {
    this.act();
    this.act(0);
    this.t.左を向く();
  }
}

class Child extends Parent {
  act(value: number = 2): void {
    if (value > 1) {
      this.t.右を向く();
    }
    this.t.前に進む();
  }
}

const d = new Child();
d.twice();
d.act(1);
d.twice();`,
    generation: generation.modifiers,
  },
  typescriptChallengeII6SuperWithTwo: {
    title: '省いたときだけ親に二を渡す',
    program: `class Parent {
  t: Turtle = new Turtle(<4-7>, 2);

  act(value: number = 0): void {
    if (value === 2) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

class Child extends Parent {
  act(value?: number): void {
    if (value === undefined) {
      super.act(2);
      this.t.右を向く();
    } else {
      super.act(value);
    }
  }
}

const d = new Child();
d.act();
d.act(2);
d.act();
d.act(1);`,
    generation: generation.modifiers,
  },
  typescriptChallengeII6SumOfArguments: {
    title: 'いくつ渡しても合計する',
    program: `class Dial {
  t: Turtle = new Turtle(<3-6>, 3);
  amount: number = 0;

  load(...values: number[]): void {
    this.amount = 0;
    for (const value of values) {
      this.amount += value;
    }
  }

  move(): void {
    if (this.amount > 2) {
      this.t.左を向く();
    }
    this.t.前に進む();
  }
}

const d = new Dial();
const values: number[] = [2, 1];
d.load(...values); // 配列の要素を一つずつ引数として渡す。
d.move();
d.load(2);
d.move();`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
