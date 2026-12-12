const comparisons = [{ selector: 'comparisonOperator', context: 'branchCondition' }] as const;
const logic = [{ selector: 'logicalOperator', context: 'branchCondition' }] as const;

const comparisonsChallenge = { fillInBlank: comparisons, bugFix: comparisons };
const logicChallenge = { fillInBlank: logic, bugFix: logic };

export const problems = {
  firstIf: {
    title: '真偽値とif文を使おう',
    program: `const 亀 = new Turtle();
const shouldMove = true;
const shouldTurnRight = false;
if (shouldMove) {
  亀.前に進む();
}
if (shouldTurnRight) {
  亀.右を向く();
}`,
  },
  storeCondition: {
    title: '値を比較しよう',
    program: `const 亀 = new Turtle();
const steps = 3;
const shouldMove = steps > 0;
if (shouldMove) {
  亀.前に進む();
}`,
  },
  choosePath: {
    title: '条件によって処理を変えよう',
    program: `const 亀 = new Turtle(2, 2);
const steps = 1;
if (steps === 2) {
  亀.右を向く();
} else {
  亀.左を向く();
}
亀.前に進む();`,
  },
  combineConditions: {
    title: '複数の条件を組み合わせよう',
    program: `const 亀 = new Turtle(2, 2);
const steps = 1;
const isPathBlocked = false;
const mustTurnRight = false;
if (steps !== 0 && !isPathBlocked) {
  亀.前に進む();
}
if (steps < 2 || mustTurnRight) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  orderedChoices: {
    title: '複数の処理から選ぼう',
    program: `const 亀 = new Turtle(3, 3);
const n = 4;
if (n <= 2) {
  亀.右を向く();
} else if (n >= 4) {
  亀.左を向く();
} else {
  亀.前に進む();
}
亀.前に進む();`,
  },
  moveIf: {
    generation: { fillInBlank: comparisons },
    title: '条件を確かめよう',
    program: `const 亀 = new Turtle();
const n = 2;
if (n >= 2) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  chooseTurn: {
    generation: { fillInBlank: comparisons },
    title: '条件に合わせて動かそう',
    program: `const 亀 = new Turtle(3, 3);
const n = 4;
if (n % 2 === 0) {
  亀.左を向く();
} else {
  亀.右を向く();
}
亀.前に進む();`,
  },
  checkBoth: {
    generation: { fillInBlank: logic },
    title: '条件を組み合わせよう',
    program: `const 亀 = new Turtle(2, 2);
const steps = 3;
const isPathBlocked = true;
if (steps > 0 && !isPathBlocked) {
  亀.前に進む();
} else {
  亀.後に戻る();
}`,
  },
  selectRoute: {
    generation: { fillInBlank: comparisons },
    title: '複数の条件を順に調べよう',
    program: `const 亀 = new Turtle(2, 2);
const n = 2;
if (n > 2) {
  亀.左を向く();
} else if (n === 2) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  chooseFallback: {
    generation: { fillInBlank: logic },
    title: '条件式を順にたどろう',
    program: `const 亀 = new Turtle(2, 2);
const steps = 1;
const mustTurnRight = true;
if (steps >= 2 || mustTurnRight) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  checkLimit: {
    generation: { bugFix: comparisons },
    title: '条件を確かめよう',
    program: `const 亀 = new Turtle();
const steps = 3;
if (steps <= 3) {
  亀.前に進む();
}
亀.右を向く();`,
  },
  chooseStep: {
    generation: { bugFix: comparisons },
    title: '条件に合わせて動かそう',
    program: `const 亀 = new Turtle(2, 2);
const x = 2;
const y = 3;
if (x !== y) {
  亀.前に進む();
} else {
  亀.後に戻る();
}`,
  },
  checkEither: {
    generation: { bugFix: logic },
    title: '条件を組み合わせよう',
    program: `const 亀 = new Turtle(3, 3);
const n = 5;
if (n < 2 || n > 4) {
  亀.左を向く();
} else {
  亀.右を向く();
}
亀.前に進む();`,
  },
  chooseDistance: {
    generation: { bugFix: comparisons },
    title: '複数の条件を順に調べよう',
    program: `const 亀 = new Turtle(3, 3);
const n = 3;
if (n < 3) {
  亀.後に戻る();
} else if (n === 3) {
  亀.前に進む();
}
亀.右を向く();`,
  },
  choosePriority: {
    generation: { bugFix: logic },
    title: '条件式を順にたどろう',
    program: `const 亀 = new Turtle(2, 2);
const n = 4;
const isLeftBlocked = false;
if (!isLeftBlocked && n < 4) {
  亀.左を向く();
}
亀.前に進む();`,
  },
  compareSteps: {
    generation: comparisonsChallenge,
    title: '数を比べて動かそう',
    program: `const 亀 = new Turtle();
const n = 1;
if (n === 1) {
  亀.前に進む();
}
亀.前に進む();`,
  },
  selectHeading: {
    generation: comparisonsChallenge,
    title: '条件によって向きを決めよう',
    program: `const 亀 = new Turtle(2, 2);
const n = 3;
if (n < 3) {
  亀.右を向く();
} else {
  亀.左を向く();
}
亀.前に進む();`,
  },
  checkFlags: {
    generation: logicChallenge,
    title: '真偽値を組み合わせよう',
    program: `const 亀 = new Turtle(3, 3);
const isReady = true;
const isPathOpen = false;
if (isReady && isPathOpen) {
  亀.前に進む();
} else {
  亀.後に戻る();
}`,
  },
  compareBalance: {
    generation: comparisonsChallenge,
    title: '計算結果を比べよう',
    program: `const 亀 = new Turtle(2, 2);
let steps = 4;
steps -= 2;
if (steps > 2) {
  亀.右を向く();
} else if (steps === 2) {
  亀.左を向く();
}
亀.前に進む();`,
  },
  chooseRange: {
    generation: logicChallenge,
    title: '数の範囲を調べよう',
    program: `const 亀 = new Turtle(2, 2);
const n = 5;
if (n >= 2 && n <= 4) {
  亀.右を向く();
}
亀.前に進む();
亀.前に進む();`,
  },
  followUpdate: {
    generation: comparisonsChallenge,
    title: '条件と値の変化を追おう',
    program: `const 亀 = new Turtle(2, 2);
let n = 1;
if (n === 1) {
  n += 2;
}
if (n !== 3) {
  亀.右を向く();
}
亀.前に進む();`,
  },
  negateChoice: {
    generation: logicChallenge,
    title: '真偽値で動きを選ぼう',
    program: `const 亀 = new Turtle(3, 3);
const n = 6;
const isEven = n % 2 === 0;
const shouldSkipEven = false;
if (!(isEven && shouldSkipEven)) {
  亀.前に進む();
}
亀.右を向く();
亀.前に進む();`,
  },
  nestedChoice: {
    generation: comparisonsChallenge,
    title: '条件の中で判断しよう',
    program: `const 亀 = new Turtle(3, 3);
let steps = 3;
if (steps >= 3) {
  steps -= 1;
  亀.前に進む();
  if (steps === 2) {
    亀.左を向く();
  }
}
亀.前に進む();`,
  },
  routeFlags: {
    generation: logicChallenge,
    title: '複数の条件と更新を追おう',
    program: `const 亀 = new Turtle(3, 3);
let n = 2;
const mustTurnRight = true;
if (n > 2 || mustTurnRight) {
  亀.右を向く();
  n += 1;
}
亀.前に進む();
if (n === 3 || n > 4) {
  亀.左を向く();
}
亀.前に進む();`,
  },
  linkedBranches: {
    generation: comparisonsChallenge,
    title: '分岐の後の値を使おう',
    program: `const 亀 = new Turtle(3, 3);
let x = 2;
let y = 2;
if (x > y) {
  亀.後に戻る();
} else if (x === y) {
  x += y;
  亀.右を向く();
}
亀.前に進む();
y += 2;
if (x === y) {
  亀.左を向く();
}
亀.前に進む();`,
  },
};
