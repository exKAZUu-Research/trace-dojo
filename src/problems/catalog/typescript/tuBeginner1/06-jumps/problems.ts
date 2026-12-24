import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptBreak1: {
    title: 'break文を使おう(1)',
    program: `const 亀 = new Turtle(<0-7>, <0-2>);
while (true) {
  if (!亀.前に進めるか()) break;
  亀.前に進む();
}`,
  },
  typescriptBreak2: {
    title: 'break文を使おう(2)',
    program: `const 亀 = new Turtle(<3-5>, <2-5>);
while (true) {
  if (!亀.前に進めるか()) break;
  亀.前に進む();
  亀.左を向く();

  if (!亀.前に進めるか()) break;
  亀.前に進む();
  亀.右を向く();
}`,
  },
  typescriptBreak3: {
    title: 'break文を使おう(3)',
    program: `const 亀 = new Turtle(<1-3>, <1-3>);
for (let i = 0; i < 4; i++) {
  for (;;) {
    亀.前に進む();
    if (!亀.前に進めるか()) break;
  }
  亀.左を向く();
}`,
  },
  typescriptBreak4: {
    title: 'break文を使おう(4)',
    program: `const 亀 = new Turtle(<2-4>, <2-4>);
for (let i = 0; i < 3; i++) {
  while (true) {
    if (!亀.前に進めるか()) break;
    亀.前に進む();
  }
  亀.右を向く();
}`,
  },
  typescriptBreak5: {
    title: 'break文を使おう(5)',
    program: `const 亀 = new Turtle(<2-4>, <4-6>);
for (let i = 0; i < 3; i++) {
  for (let j = 0; j < 5; j++) {
    if (!亀.前に進めるか()) break;
    亀.前に進む();
    if (j % 2 === 0) {
      亀.右を向く();
    } else {
      亀.左を向く();
    }
  }
  亀.左を向く();
}`,
  },
  typescriptContinue1: {
    title: 'continue文を使おう(1)',
    program: `const 亀 = new Turtle(<3-6>, 1);
for (let i = 0; i < <4-6>; i++) {
  if (i === 2) {
    continue;
  }
  亀.前に進む();
}`,
  },
  typescriptContinue2: {
    title: 'continue文を使おう(2)',
    program: `const 亀 = new Turtle(<2-4>, <3-6>);
for (let i = 0; i < <5-8>; i++) {
  if (i % 3 === 1) {
    亀.左を向く();
    continue;
  }
  亀.前に進む();
}`,
  },
  typescriptContinue3: {
    title: 'continue文を使おう(3)',
    program: `const 亀 = new Turtle(<4-7>, 0);
for (let i = 0; i < 2; i++) {
  for (let j = i * 3; j < 8; j++) {
    if (j % 4 === 1) {
      亀.左を向く();
      continue;
    } else if (j % 4 === 3) {
      亀.右を向く();
      continue;
    }
    亀.前に進む();
  }
  亀.右を向く();
}`,
  },
  typescriptContinue4: {
    title: 'continue文を使おう(4)',
    program: `const 亀 = new Turtle(<1-4>, 2);
for (let i = 0; i < 3; i++) {
  for (let j = i; j < 6; j++) {
    if (j % 2 === 1) {
      亀.左を向く();
      continue;
    }
    if (亀.前に進めるか()) {
      亀.前に進む();
    }
  }
  亀.右を向く();
}`,
  },
  typescriptContinue5: {
    title: 'continue文を使おう(5)',
    program: `const 亀 = new Turtle(<2-5>, 3);
for (let i = 0; i < 3; i++) {
  for (let j = i; j < 5; j++) {
    if (j % 4 === 1) {
      亀.右を向く();
      continue;
    } else if (j % 3 === 0) {
      亀.左を向く();
      continue;
    }
    if (亀.前に進めるか()) {
      亀.前に進む();
    }
  }
}`,
  },
  typescriptChallengeI6DropBelow: {
    title: '残りの数を調べる break',
    program: `let total = 6;
for (let i = 1; i < 6; i++) {
  total -= i;
  if (total <= 3) {
    break;
  }
}
const 亀 = new Turtle(total, <1-6>);
亀.右を向く();
亀.前に進む();
亀.前に進む();`,
    generation: generation.jumps,
  },
  typescriptChallengeI6BreakFirst: {
    title: '先頭で調べる break',
    program: `const 亀 = new Turtle(<0-6>, <1-4>);
for (let i = 0; i < 4; i++) {
  if (i === 2) {
    break;
  }
  亀.前に進む();
}
亀.右を向く();
亀.前に進む();
亀.左を向く();`,
    generation: generation.jumps,
  },
  typescriptChallengeI6BreakLast: {
    title: '末尾で調べる break',
    program: `const 亀 = new Turtle(<0-6>, <1-3>);
for (let i = 0; i < 4; i++) {
  亀.前に進む();
  if (i === 1) {
    break;
  }
}
亀.後に戻る();
亀.右を向く();
亀.前に進む();`,
    generation: generation.jumps,
  },
  typescriptChallengeI6InnerOnly: {
    title: '短くなる内側の繰り返し',
    program: `const 亀 = new Turtle(<2-6>, 2);
for (let i = 0; i < 2; i++) {
  for (let j = 0; j < 4; j++) {
    亀.前に進む();
    if (j === 1 - i) {
      break;
    }
  }
  亀.左を向く();
}
亀.後に戻る();`,
    generation: generation.jumps,
  },
  typescriptChallengeI6SkippedSubtraction: {
    title: '引かない回がある引き算',
    program: `let total = 8;
for (let i = 1; i < 5; i++) {
  if (i === 3) {
    continue;
  }
  total -= i;
}
const 亀 = new Turtle(total, <2-6>);
亀.右を向く();
亀.前に進む();`,
    generation: generation.jumps,
  },
  typescriptChallengeI6LastOneSkipped: {
    title: '減らしてから continue',
    program: `const 亀 = new Turtle(<1-5>, 5);
let remaining = 3;
while (remaining > 0) {
  remaining--;
  if (remaining === 0) {
    continue;
  }
  亀.後に戻る();
}
亀.左を向く();
亀.前に進む();`,
    generation: generation.jumps,
  },
  typescriptChallengeI6SkipAndQuit: {
    title: 'continue と break を一つのループに',
    program: `const 亀 = new Turtle(<2-6>, 1);
for (let i = 0; i < 6; i++) {
  if (i === 0) {
    continue;
  }
  if (i === 3) {
    break;
  }
  亀.前に進む();
}
亀.左を向く();
亀.前に進む();`,
    generation: generation.jumps,
  },
  typescriptChallengeI6TurnAtWall: {
    title: '移動の可否と break',
    program: `const 亀 = new Turtle(<2-6>, 2);
亀.右を向く();
for (let i = 0; i < 5; i++) {
  if (!亀.前に進めるか()) {
    亀.左を向く();
    break;
  }
  亀.前に進む();
}
亀.前に進む();
亀.左を向く();`,
    generation: generation.jumps,
  },
  typescriptChallengeI6InnerSkip: {
    title: '内側の一回を飛ばす',
    program: `const 亀 = new Turtle(<1-5>, 4);
for (let i = 0; i < 2; i++) {
  for (let j = 0; j < 2; j++) {
    if (j === i) {
      continue;
    }
    亀.後に戻る();
  }
  亀.左を向く();
}`,
    generation: generation.jumps,
  },
  typescriptChallengeI6SwitchThenBreak: {
    title: 'switch の break とループの break',
    program: `const 亀 = new Turtle(<2-6>, 4);
for (let i = 0; i < 5; i++) {
  switch (i) {
    case 0:
      亀.左を向く();
      break;
    default:
      亀.前に進む();
      break;
  }
  if (i === 2) {
    break;
  }
  亀.左を向く();
}`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
