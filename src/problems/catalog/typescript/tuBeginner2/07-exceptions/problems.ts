import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptException1: {
    title: '例外(1)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-6>, 0);

  drawLine(): void {
    for (let i = 0; i < 4; i++) {
      if (!this.t.前に進めるか()) {
        throw new Error("前に進めない！");
      }
      this.t.前に進む();
    }
  }
}

const m = new MyTurtle();
try {
  m.drawLine();
  m.drawLine();
} catch (e) {
  m.t.右を向く();
  m.t.前に進む();
}`,
  },
  typescriptException2: {
    title: '例外(2)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-6>, 0);

  drawLine(): void {
    for (let i = 0; i < 4; i++) {
      if (!this.t.前に進めるか()) {
        throw new Error("前に進めない！");
      }
      this.t.前に進む();
    }
  }
}

const m = new MyTurtle();
try {
  m.drawLine();
  m.drawLine();
} catch (e) {
  // RangeError は、値が範囲外のときに使う組み込みの例外。
  if (e instanceof RangeError) {
    m.t.右を向く();
    m.t.前に進む();
  } else {
    throw e; // catchした例外をもう一度throwする。
  }
}`,
  },
  typescriptException3: {
    title: '例外(3)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-6>, 0);

  drawLine(): void {
    for (let i = 0; i < 4; i++) {
      if (!this.t.前に進めるか()) {
        throw new Error("前に進めない！");
      }
      this.t.前に進む();
    }
  }
}

const m = new MyTurtle();
try {
  m.drawLine();
  m.drawLine();
} catch (e) {
  m.t.右を向く();
  m.t.前に進む();
  m.t.左を向く();
}`,
  },
  typescriptException4: {
    title: '例外(4)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-6>, 0);

  drawLine(): void {
    try {
      for (let i = 0; i < 4; i++) {
        if (!this.t.前に進めるか()) {
          throw new Error("前に進めない！");
        }
        this.t.前に進む();
      }
    } catch (e) {
      this.t.右を向く();
      throw e; // catchした例外をもう一度throwする。
    }
  }
}

const m = new MyTurtle();
try {
  m.drawLine();
  m.drawLine();
} catch (e) {
  m.t.前に進む();
  m.t.右を向く();
}`,
  },
  typescriptException5: {
    title: '例外(5)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-6>, 0);

  drawLine(): void {
    try {
      for (let i = 0; i < 4; i++) {
        if (!this.t.前に進めるか()) {
          throw new Error("前に進めない！");
        }
        this.t.前に進む();
      }
    } catch (e) {
      this.t.右を向く();
      throw e; // catchした例外をもう一度throwする。
    }
  }
}

const m = new MyTurtle();
try {
  m.drawLine();
  m.drawLine();
} catch (e) {
  m.t.前に進む();
  throw e; // catchした例外をもう一度throwする。
}`,
  },
  typescriptCustomException1: {
    title: '独自に定義した例外(1)',
    program: `class OutOfBoardError extends Error {}

class MyTurtle {
  t: Turtle = new Turtle(<0-6>, 0);

  drawLine(): void {
    try {
      for (let i = 0; i < 4; i++) {
        if (!this.t.前に進めるか()) {
          throw new OutOfBoardError();
        }
        this.t.前に進む();
      }
    } catch (e) {
      this.t.右を向く();
      this.t.前に進む();
    }
  }
}

const m = new MyTurtle();
m.drawLine();
m.drawLine();`,
  },
  typescriptCustomException2: {
    title: '独自に定義した例外(2)',
    program: `class MyTurtle {
  t: Turtle = new Turtle(<0-6>, 0);

  drawLine(): void {
    for (let i = 0; i < 4; i++) {
      if (!this.t.前に進めるか()) {
        throw new OutOfBoardError();
      }
      this.t.前に進む();
    }
  }
}

class OutOfBoardError extends Error {}

const m = new MyTurtle();
try {
  m.drawLine();
  m.drawLine();
} catch (e) {
  if (e instanceof OutOfBoardError) {
    m.t.右を向く();
    m.t.前に進む();
  } else {
    throw e;
  }
}`,
  },
  typescriptCustomException3: {
    title: '独自に定義した例外(3)',
    program: `class OutOfBoardError extends Error {}
class ColoredError extends Error {}

class MyTurtle {
  t: Turtle = new Turtle(<0-6>, <0-6>);

  drawSquare(): void {
    for (let i = 0; i < 4; i++) {
      if (!this.t.前に進めるか()) {
        throw new OutOfBoardError();
      }
      if (this.t.前のマスが塗られているか()) {
        throw new ColoredError();
      }
      this.t.前に進む();
      this.t.右を向く();
    }
  }
}

const m = new MyTurtle();
try {
  m.drawSquare();
} catch (e) {
  if (e instanceof OutOfBoardError) {
    m.t.右を向く();
    m.t.前に進む();
  } else if (e instanceof ColoredError) {
    m.t.前に進む();
    m.t.左を向く();
  } else {
    throw e;
  }
}`,
  },
  typescriptCustomException4: {
    title: '独自に定義した例外(4)',
    program: `class OutOfBoardError extends Error {}
class ColoredError extends Error {}

class MyTurtle {
  t: Turtle = new Turtle(5, <0-5>);

  drawSquare(): void {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 2; j++) {
        if (!this.t.前に進めるか()) {
          throw new OutOfBoardError();
        }
        if (this.t.前のマスが塗られているか()) {
          throw new ColoredError();
        }
        this.t.前に進む();
      }
      this.t.右を向く();
    }
  }
}

const m = new MyTurtle();
try {
  m.drawSquare();
} catch (e) {
  m.t.左を向く();
  m.t.左を向く();
  m.t.前に進む();
}`,
  },
  typescriptCustomException5: {
    title: '独自に定義した例外(5)',
    program: `class OutOfBoardError extends Error {}
class ColoredError extends Error {}

class MyTurtle {
  t: Turtle = new Turtle(<3-6>, 5);

  drawSquare(size: number): void {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < size; j++) {
        if (!this.t.前に進めるか()) {
          throw new OutOfBoardError();
        }
        if (this.t.前のマスが塗られているか()) {
          throw new ColoredError();
        }
        this.t.前に進む();
      }
      this.t.右を向く();
    }
  }
}

const m = new MyTurtle();
for (let n = 0; n < 3; n++) {
  try {
    m.drawSquare(n + 1);
  } catch (e) {
    if (e instanceof OutOfBoardError) {
      m.t.右を向く();
      m.t.右を向く();
    } else if (e instanceof ColoredError) {
      m.t.前に進む();
      m.t.前に進む();
    } else {
      throw e;
    }
  }
}`,
  },
  typescriptChallengeII7ValidateBeforeMove: {
    title: '進む前の例外',
    program: `function advance(t: Turtle, count: number): void {
  if (count < 0) {
    throw new Error();
  }
  for (let i = 0; i < count; i++) {
    t.前に進む();
  }
}

const t = new Turtle(<0-4>, <0-5>);
try {
  advance(t, -1);
  t.左を向く();
} catch (e) {
  t.右を向く();
  t.前に進む();
}
advance(t, 2);
t.左を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7PartialProgress: {
    title: '途中まで進んだ後の例外',
    program: `function risky(t: Turtle, count: number): void {
  t.前に進む();
  if (count === 0) {
    throw new Error();
  }
  t.左を向く();
}

const t = new Turtle(<1-5>, <1-4>);
try {
  risky(t, 0);
  t.後に戻る();
} catch (e) {
  t.右を向く();
  t.前に進む();
}
t.左を向く();
t.前に進む();
t.後に戻る();
t.右を向く();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7SkippedTrySuffix: {
    title: '実行されないtryの続き',
    program: `function reject(value: number): void {
  if (value === 0) {
    throw new Error();
  }
}

const t = new Turtle(<1-5>, <1-4>);
let remaining = 1;
try {
  t.前に進む();
  remaining--;
  reject(remaining);
  t.左を向く();
  t.前に進む();
} catch (e) {
  t.右を向く();
  t.前に進む();
}
t.左を向く();
t.前に進む();
t.後に戻る();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7LocalRecovery: {
    title: '関数の中で回復する',
    program: `function visit(t: Turtle, value: number): void {
  try {
    t.前に進む();
    if (value === 0) {
      throw new Error();
    }
    t.右を向く();
  } catch (e) {
    t.左を向く();
    t.後に戻る();
  }
}

const t = new Turtle(<1-6>, <0-5>);
visit(t, 0);
t.前に進む();
visit(t, 1);
t.右を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7RethrowHeading: {
    title: '受け止めた例外を投げ直す',
    program: `function inner(t: Turtle, n: number): void {
  try {
    t.前に進む();
    if (n === 1) {
      throw new Error();
    }
  } catch (e) {
    t.右を向く();
    throw e;
  }
}

const t = new Turtle(<0-5>, <0-5>);
try {
  inner(t, 1);
  t.左を向く();
} catch (e) {
  t.前に進む();
  t.前に進む();
}
t.左を向く();
t.前に進む();
t.後に戻る();
t.右を向く();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7SecondRequestRejected: {
    title: '二度目の依頼で例外',
    program: `class EmptyRequestError extends Error {}

function request(t: Turtle, amount: number): void {
  if (amount === 0) {
    throw new EmptyRequestError();
  }
  t.前に進む();
  t.前に進む();
}

const t = new Turtle(<0-6>, <0-4>);
try {
  request(t, 1);
  request(t, 0);
  t.後に戻る();
} catch (e) {
  if (e instanceof EmptyRequestError) {
    t.右を向く();
    t.前に進む();
  } else {
    throw e;
  }
}
t.左を向く();
t.前に進む();
t.後に戻る();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7BudgetException: {
    title: '残りがなくなった例外',
    program: `class NoBudgetError extends Error {}

function check(remaining: number): void {
  if (remaining <= 0) {
    throw new NoBudgetError();
  }
}

const t = new Turtle(<0-6>, <0-5>);
let remaining = 1;
try {
  for (let i = 0; i < 3; i++) {
    check(remaining);
    t.前に進む();
    remaining--;
  }
} catch (e) {
  if (e instanceof NoBudgetError) {
    t.右を向く();
    t.前に進む();
  } else {
    throw e;
  }
}
t.左を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7CatchEachIteration: {
    title: '各回の例外を受け止める',
    program: `class SkippedVisitError extends Error {}

function check(n: number): void {
  if (n === 1) {
    throw new SkippedVisitError();
  }
}

const t = new Turtle(<0-5>, <0-6>);
for (let i = 0; i < 3; i++) {
  try {
    check(i);
    t.前に進む();
  } catch (e) {
    if (e instanceof SkippedVisitError) {
      t.右を向く();
    } else {
      throw e;
    }
  }
}
t.前に進む();
t.左を向く();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7CatchWholeLoop: {
    title: 'ループ全体から抜ける例外',
    program: `class RouteFinishedError extends Error {}

function check(n: number): void {
  if (n === 1) {
    throw new RouteFinishedError();
  }
}

const t = new Turtle(<0-6>, <0-4>);
try {
  for (let i = 0; i < 4; i++) {
    t.前に進む();
    check(i);
  }
} catch (e) {
  if (e instanceof RouteFinishedError) {
    t.右を向く();
    t.前に進む();
  } else {
    throw e;
  }
}
t.左を向く();
t.前に進む();
t.後に戻る();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII7TranslatedException: {
    title: '例外を別の種類に変える',
    program: `class RouteAlertError extends Error {}

function convert(t: Turtle, n: number): void {
  try {
    t.前に進む();
    if (n === 0) {
      throw new Error();
    }
  } catch (e) {
    t.右を向く();
    throw new RouteAlertError();
  }
}

const t = new Turtle(<0-5>, <0-5>);
try {
  convert(t, 0);
  t.後に戻る();
} catch (e) {
  if (e instanceof RouteAlertError) {
    t.前に進む();
    t.左を向く();
    t.前に進む();
  } else {
    throw e;
  }
}
t.後に戻る();
t.右を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
