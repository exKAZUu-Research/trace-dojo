const bounds = [{ selector: 'comparisonOperator', context: 'loopCondition' }] as const;
const guards = [{ selector: 'comparisonOperator', context: 'branchCondition' }] as const;

const boundsChallenge = { fillInBlank: bounds, bugFix: bounds };
const guardsChallenge = { fillInBlank: guards, bugFix: guards };

export const problems = {
  countWhile: {
    title: '条件によって繰り返そう',
    program: `const 亀 = new Turtle();
let i = 0;
while (i < 3) {
  亀.前に進む();
  i += 1;
}`,
  },
  countFor: {
    title: '決まった回数繰り返そう',
    program: `const 亀 = new Turtle(2, 2);
for (let i = 0; i < 3; i += 1) {
  亀.前に進む();
  亀.右を向く();
}`,
  },
  turnInLoop: {
    title: '繰り返しと条件分岐',
    program: `const 亀 = new Turtle();
for (let i = 0; i < 3; i += 1) {
  if (i === 1) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  stopLoop: {
    title: '繰り返しを途中で終えよう',
    program: `const 亀 = new Turtle();
for (let i = 0; i < 4; i += 1) {
  if (i === 2) {
    break;
  }
  亀.前に進む();
}`,
  },
  skipStep: {
    title: '処理をスキップしよう',
    program: `const 亀 = new Turtle(2, 2);
for (let i = 0; i < 3; i += 1) {
  亀.前に進む();
  if (i === 1) {
    continue;
  }
  亀.右を向く();
}`,
  },
  nestedLoops: {
    title: '二重ループを使おう',
    program: `const 亀 = new Turtle();
for (let i = 0; i < 2; i += 1) {
  for (let j = 0; j < 2; j += 1) {
    亀.前に進む();
  }
}`,
  },
  countDown: {
    generation: { fillInBlank: bounds },
    title: '繰り返しの条件を調べよう',
    program: `const 亀 = new Turtle(1, 1);
let remaining = 3;
while (remaining > 0) {
  亀.前に進む();
  remaining -= 1;
}
亀.右を向く();`,
  },
  countTurns: {
    generation: { fillInBlank: bounds },
    title: '反復回数を考えよう',
    program: `const 亀 = new Turtle(3, 3);
for (let i = 1; i <= 3; i += 1) {
  亀.左を向く();
}
亀.前に進む();`,
  },
  turnAt: {
    generation: { fillInBlank: guards },
    title: '繰り返しの中で判断しよう',
    program: `const 亀 = new Turtle(3, 3);
for (let i = 1; i <= 3; i += 1) {
  亀.前に進む();
  if (i === 2) {
    亀.左を向く();
  }
}`,
  },
  exitAt: {
    generation: { fillInBlank: guards },
    title: '反復の流れをたどろう（1）',
    program: `const 亀 = new Turtle(2, 2);
for (let i = 1; i <= 4; i += 1) {
  亀.前に進む();
  if (i >= 2) {
    break;
  }
  亀.右を向く();
}`,
  },
  skipTurn: {
    generation: { fillInBlank: guards },
    title: '反復の流れをたどろう（2）',
    program: `const 亀 = new Turtle(3, 3);
for (let i = 0; i < 4; i += 1) {
  亀.左を向く();
  if (i === 1) {
    continue;
  }
  亀.前に進む();
}`,
  },
  repeatCorner: {
    generation: { bugFix: bounds },
    title: '繰り返しの条件を調べよう',
    program: `const 亀 = new Turtle(2, 2);
let i = 0;
while (i < 2) {
  亀.右を向く();
  亀.前に進む();
  i += 1;
}`,
  },
  countBack: {
    generation: { bugFix: bounds },
    title: '反復回数を考えよう',
    program: `const 亀 = new Turtle(2, 4);
for (let i = 3; i >= 1; i -= 1) {
  亀.後に戻る();
}`,
  },
  turnAfter: {
    generation: { bugFix: guards },
    title: '繰り返しの中で判断しよう',
    program: `const 亀 = new Turtle(2, 2);
for (let i = 0; i < 3; i += 1) {
  if (i > 0) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  earlyExit: {
    generation: { bugFix: guards },
    title: '反復の流れをたどろう（1）',
    program: `const 亀 = new Turtle();
for (let i = 0; i < 5; i += 1) {
  if (i > 2) {
    break;
  }
  亀.前に進む();
}
亀.右を向く();`,
  },
  skipMove: {
    generation: { bugFix: guards },
    title: '反復の流れをたどろう（2）',
    program: `const 亀 = new Turtle(2, 2);
for (let i = 1; i <= 3; i += 1) {
  亀.右を向く();
  if (i !== 2) {
    continue;
  }
  亀.前に進む();
}`,
  },
  whileBack: {
    generation: boundsChallenge,
    title: '条件と回数を確かめよう',
    program: `const 亀 = new Turtle(2, 5);
let i = 1;
while (i <= 3) {
  亀.後に戻る();
  i += 1;
}`,
  },
  repeatTurn: {
    generation: boundsChallenge,
    title: '同じ動作を繰り返そう',
    program: `const 亀 = new Turtle(3, 3);
for (let i = 0; i < 2; i += 1) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  repeatStep: {
    generation: boundsChallenge,
    title: 'カウンタの変化を追おう',
    program: `const 亀 = new Turtle(1, 1);
for (let i = 3; i > 1; i -= 1) {
  亀.前に進む();
}`,
  },
  turnOnEven: {
    generation: guardsChallenge,
    title: '反復中の値を調べよう',
    program: `const 亀 = new Turtle(3, 3);
for (let i = 1; i <= 4; i += 1) {
  if (i % 2 === 0) {
    亀.右を向く();
  }
  亀.前に進む();
}`,
  },
  countedExit: {
    generation: guardsChallenge,
    title: '終了までの流れを追おう',
    program: `const 亀 = new Turtle(3, 3);
for (let i = 4; i > 0; i -= 1) {
  亀.左を向く();
  if (i <= 2) {
    break;
  }
  亀.前に進む();
}`,
  },
  alternateSkip: {
    generation: guardsChallenge,
    title: '処理の順序を考えよう',
    program: `const 亀 = new Turtle(3, 3);
for (let i = 0; i < 4; i += 1) {
  亀.前に進む();
  if (i % 2 === 0) {
    continue;
  }
  亀.左を向く();
}`,
  },
  whileTurn: {
    generation: guardsChallenge,
    title: 'カウンタと向きを追おう',
    program: `const 亀 = new Turtle(2, 2);
let remaining = 3;
while (remaining > 0) {
  亀.前に進む();
  remaining -= 1;
  if (remaining === 1) {
    亀.右を向く();
  }
}`,
  },
  nestedTurns: {
    generation: boundsChallenge,
    title: '内側と外側の反復を追おう',
    program: `const 亀 = new Turtle(3, 3);
for (let i = 1; i <= 2; i += 1) {
  for (let j = 1; j <= i; j += 1) {
    亀.右を向く();
  }
}
亀.前に進む();`,
  },
  linkedCounter: {
    generation: guardsChallenge,
    title: '二つの値の変化を追おう',
    program: `const 亀 = new Turtle(3, 3);
let sum = 0;
for (let i = 1; i <= 3; i += 1) {
  sum += i;
  if (sum >= 3) {
    亀.左を向く();
  }
  亀.前に進む();
}`,
  },
  nestedSteps: {
    generation: guardsChallenge,
    title: '二重ループと条件を組み合わせよう',
    program: `const 亀 = new Turtle(2, 2);
for (let i = 0; i < 2; i += 1) {
  for (let j = 0; j < 2; j += 1) {
    if (i >= j) {
      亀.前に進む();
    }
  }
  亀.右を向く();
}`,
  },
};
