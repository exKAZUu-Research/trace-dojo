import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptDoubleLoop1: {
    title: '二重ループ(1)',
    program: `const t = new Turtle(<0-4>, <0-4>);
for (let i = 0; i < 2; i++) {
  for (let j = 0; j < <1-4>; j++) {
    t.前に進む();
  }
  t.右を向く();
}`,
  },
  typescriptDoubleLoop2: {
    title: '二重ループ(2)',
    program: `const t = new Turtle(<0-4>, <0-4>);
t.右を向く();
for (let i = 0; i < 2; i++) {
  for (let j = 0; j < <1-4>; j++) {
    t.前に進む();
  }
  t.左を向く();
}`,
  },
  typescriptDoubleLoop3: {
    title: '二重ループ(3)',
    program: `const t = new Turtle(<0-4>, <0-3>);
for (let i = <3-4>; i > 0; i--) {
  for (let j = 0; j < i; j++) {
    t.前に進む();
  }
  t.右を向く();
}`,
  },
  typescriptDoubleLoop4: {
    title: '二重ループ(4)',
    program: `const t = new Turtle(<0-4>, <0-3>);
for (let i = 3; i > 0; i--) {
  let j = i;
  while (j >= 0) {
    t.前に進む();
    j--;
  }
  t.右を向く();
}`,
  },
  typescriptDoubleLoop5: {
    title: '二重ループ(5)',
    program: `const t = new Turtle(<0-4>, 0);
for (let i = 0; i < 3; i++) {
  for (let j = <0-2>; j <= i; j++) {
    t.前に進む();
  }
  t.右を向く();
  for (let k = 0; k < i; k++) {
    t.前に進む();
  }
  t.左を向く();
}`,
  },
  typescriptIf1: {
    title: 'if文を使おう(1)',
    program: `const t = new Turtle(<0-4>, <0-4>);
for (let i = 0; i < <7-9>; i++) {
  t.前に進む();
  if (i % 3 === 2) {
    t.右を向く();
  }
}`,
  },
  typescriptIf2: {
    title: 'if文を使おう(2)',
    program: `const t = new Turtle(<0-5>, <0-4>);
t.右を向く();
for (let i = 0; i < <6-8>; i++) {
  t.前に進む();
  if (i % 3 === 1) {
    t.左を向く();
  }
}`,
  },
  typescriptIf3: {
    title: 'if文を使おう(3)',
    program: `const t = new Turtle(<0-5>, <0-4>);
for (let i = 0; i < <3-6>; i++) {
  t.前に進む();
  if (i % 2 === 0) {
    t.右を向く();
  } else {
    t.左を向く();
  }
}`,
  },
  typescriptIf4: {
    title: 'if文を使おう(4)',
    program: `const t = new Turtle(<0-3>, <0-3>);
for (let i = 0; i < <3-5>; i++) {
  for (let j = 0; j < 2; j++) {
    if (j % 2 === 0) {
      t.前に進む();
    } else {
      t.右を向く();
    }
  }
  t.前に進む();
  t.左を向く();
}`,
  },
  typescriptChallengeI4InnerCountdown: {
    title: '内側で数え直す',
    program: `const t = new Turtle(<1-7>, <2-7>);
for (let i = 0; i < 2; i++) {
  for (let j = 1; j > 0; j--) {
    t.後に戻る();
  }
  t.右を向く();
}
t.前に進む();`,
    generation: generation.branches,
  },
  typescriptChallengeI4EmptyInnerPass: {
    title: '空の内側ループ',
    program: `const t = new Turtle(<0-6>, <0-6>);
for (let i = 0; i < 2; i++) {
  for (let j = 0; j < i; j++) {
    t.前に進む();
  }
  t.右を向く();
}
t.後に戻る();`,
    generation: generation.branches,
  },
  typescriptChallengeI4GridAccumulator: {
    title: '二重ループの合計',
    program: `let sum = <0-3>;
for (let i = 0; i < 2; i++) {
  for (let j = 0; j < 2; j++) {
    sum += i + j;
  }
}
const t = new Turtle(sum, <0-6>);
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.branches,
  },
  typescriptChallengeI4InnerAlternation: {
    title: '内側の番号で分ける',
    program: `const t = new Turtle(<0-6>, <0-6>);
for (let i = 0; i < 2; i++) {
  for (let j = 0; j < 2; j++) {
    if (j === 0) {
      t.前に進む();
    } else {
      t.後に戻る();
    }
  }
  t.右を向く();
}`,
    generation: generation.branches,
  },
  typescriptChallengeI4DependentStart: {
    title: '外側から始まる番号',
    program: `const t = new Turtle(<0-6>, <0-4>);
for (let i = 0; i < 2; i++) {
  for (let j = i; j < 2; j++) {
    t.前に進む();
  }
  t.右を向く();
}
t.後に戻る();`,
    generation: generation.branches,
  },
  typescriptChallengeI4UpdatedCondition: {
    title: '更新してから判定',
    program: `const t = new Turtle(<0-5>, <0-7>);
let n = 0;
for (let i = 0; i < 3; i++) {
  n++;
  if (n < 2) {
    t.右を向く();
  } else {
    t.前に進む();
  }
}`,
    generation: generation.branches,
  },
  typescriptChallengeI4IndependentConditions: {
    title: '二つの判定',
    program: `const t = new Turtle(<0-5>, <0-7>);
let state = 0;
for (let i = 0; i < 2; i++) {
  if (state === 0) {
    state = 1;
    t.右を向く();
  }
  if (state === 1) {
    t.前に進む();
  }
}`,
    generation: generation.branches,
  },
  typescriptChallengeI4NestedConditions: {
    title: '内側まで進む判定',
    program: `const t = new Turtle(<0-4>, <0-6>);
for (let i = 0; i < 3; i++) {
  if (i > 0) {
    if (i === 1) {
      t.右を向く();
    } else {
      t.前に進む();
    }
  }
  t.前に進む();
}`,
    generation: generation.branches,
  },
  typescriptChallengeI4BranchAssignment: {
    title: '分岐で変わる値',
    program: `let x = <1-5>;
for (let i = 0; i < 2; i++) {
  if (i === 0) {
    x += 2;
  } else {
    x--;
  }
}
const t = new Turtle(x, <0-6>);
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.branches,
  },
  typescriptChallengeI4LaggedState: {
    title: '一つ前の値で判定',
    program: `const t = new Turtle(<0-6>, <0-6>);
let previous = 0;
for (let i = 1; i < 4; i++) {
  if (previous === 1) {
    t.右を向く();
  } else {
    t.前に進む();
  }
  previous = i;
}`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
