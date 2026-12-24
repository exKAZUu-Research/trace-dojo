import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptElseIf1: {
    title: 'else if文を使おう(1)',
    program: `const 亀 = new Turtle(3, 2);
for (let i = 0; i < <5-8>; i++) {
  if (i < 3) {
    亀.前に進む();
  } else if (i === 3) {
    亀.右を向く();
  } else {
    亀.後に戻る();
  }
}`,
  },
  typescriptElseIf2: {
    title: 'else if文を使おう(2)',
    program: `const 亀 = new Turtle(6, 1);
for (let i = 0; i < <5-8>; i++) {
  if (i % 4 === 0) {
    亀.左を向く();
  } else if (i % 4 === 1) {
    亀.前に進む();
  } else if (i % 4 === 2) {
    亀.右を向く();
  } else {
    亀.前に進む();
  }
}`,
  },
  typescriptElseIf3: {
    title: 'else if文を使おう(3)',
    program: `const 亀 = new Turtle(<4-7>, 5);
for (let i = 0; i < 7; i++) {
  if (i < 2) {
    亀.後に戻る();
  } else if (i === 3) {
    亀.左を向く();
  } else if (i === <4-6>) {
    亀.右を向く();
  } else {
    亀.前に進む();
  }
}`,
  },
  typescriptElseIf4: {
    title: 'else if文を使おう(4)',
    program: `const 亀 = new Turtle(<1-4>, 4);
for (let i = 0; i < <6-8>; i++) {
  if (i % 5 === 0) {
    亀.後に戻る();
  } else if (i % 5 === 1) {
    亀.右を向く();
  } else if (i % 5 === 2) {
    亀.前に進む();
  } else {
    亀.左を向く();
  }
}`,
  },
  typescriptElseIf5: {
    title: 'else if文を使おう(5)',
    program: `const 亀 = new Turtle(<4-7>, 0);
for (let i = 0; i < <7-9>; i++) {
  if (i % 5 === 2) {
    亀.左を向く();
  } else if (i % 5 === 4) {
    亀.右を向く();
  } else {
    亀.前に進む();
  }
}`,
  },
  typescriptSwitch1: {
    title: 'switch文を使おう(1)',
    program: `const 亀 = new Turtle(3, 5);
for (let i = 0; i < <5-8>; i++) {
  switch (i) {
    case 0:
    case 2:
      亀.後に戻る();
      break;
    case 1:
      亀.右を向く();
      break;
    default:
      亀.前に進む();
      break;
  }
}`,
  },
  typescriptSwitch2: {
    title: 'switch文を使おう(2)',
    program: `const 亀 = new Turtle(2, 2);
for (let i = 0; i < <5-8>; i++) {
  switch (i % 3) {
    case 0:
      亀.前に進む();
      break;
    case 1:
      亀.右を向く();
      break;
    default:
      亀.後に戻る();
      break;
  }
}`,
  },
  typescriptSwitch3: {
    title: 'switch文を使おう(3)',
    program: `const 亀 = new Turtle(<2-5>, 4);
for (let i = 0; i < <6-8>; i++) {
  switch (i) {
    case 0:
    case 1:
      亀.後に戻る();
      break;
    case 2:
      亀.右を向く();
      break;
    case 3:
    case 4:
      亀.前に進む();
      break;
    default:
      亀.左を向く();
  }
}`,
  },
  typescriptSwitch4: {
    title: 'switch文を使おう(4)',
    program: `const 亀 = new Turtle(<2-5>, 4);
for (let i = 0; i < <7-9>; i++) {
  switch (i % 5) {
    case 0:
      亀.右を向く();
      break;
    case 1:
      亀.前に進む();
      break;
    case 2:
      亀.左を向く();
      break;
    default:
      亀.後に戻る();
  }
}`,
  },
  typescriptSwitch5: {
    title: 'switch文を使おう(5)',
    program: `const 亀 = new Turtle(<1-4>, 5);
for (let i = 0; i < <9-11>; i++) {
  switch (i % 6) {
    case 0:
    case 1:
      亀.後に戻る();
      break;
    case 2:
      亀.左を向く();
      break;
    case 3:
      亀.後に戻る();
      break;
    default:
      亀.前に進む();
  }
}`,
  },
  typescriptChallengeI5FirstTrueWins: {
    title: '最初に成り立つ条件だけ',
    program: `const 亀 = new Turtle(<2-6>, 2);
for (let n = 3; n > 0; n--) {
  if (n >= 2) {
    亀.前に進む();
  } else if (n >= 1) {
    亀.左を向く();
  } else {
    亀.後に戻る();
  }
}
亀.前に進む();
亀.前に進む();`,
    generation: generation.selection,
  },
  typescriptChallengeI5RisingCategories: {
    title: '増えていく番号の三分岐',
    program: `const 亀 = new Turtle(<1-5>, 5);
for (let n = 1; n < 4; n++) {
  if (n < 2) {
    亀.後に戻る();
    亀.左を向く();
  } else if (n === 2) {
    亀.後に戻る();
  } else {
    亀.右を向く();
    亀.後に戻る();
  }
}
亀.左を向く();`,
    generation: generation.selection,
  },
  typescriptChallengeI5TotalSelector: {
    title: '計算した値で選ぶ',
    program: `const 亀 = new Turtle(<2-6>, 4);
let total = 1;
for (let i = 1; i < 4; i++) {
  total += i;
  switch (total % 3) {
    case 1:
      亀.後に戻る();
      break;
    default:
      亀.右を向く();
      break;
  }
}
亀.前に進む();`,
    generation: generation.selection,
  },
  typescriptChallengeI5SharedCase: {
    title: '同じ計算をまとめる case',
    program: `let x = <4-8>;
for (let n = 1; n < 4; n++) {
  switch (n) {
    case 1:
    case 2:
      x -= 2;
      break;
    default:
      x += 1;
      break;
  }
}
const 亀 = new Turtle(x, 4);
亀.後に戻る();
亀.右を向く();
亀.前に進む();
亀.前に進む();`,
    generation: generation.selection,
  },
  typescriptChallengeI5FallbackState: {
    title: '知らない状態からの復帰',
    program: `const 亀 = new Turtle(<1-5>, 4);
let state = 7;
for (let i = 0; i < 2; i++) {
  switch (state) {
    case 2:
      亀.前に進む();
      break;
    default:
      state = 2;
      亀.左を向く();
      break;
  }
}
亀.右を向く();
亀.前に進む();`,
    generation: generation.selection,
  },
  typescriptChallengeI5TwoActions: {
    title: '一つの case に二つの動き',
    program: `const 亀 = new Turtle(<1-5>, 3);
for (let n = 0; n < 2; n++) {
  switch (n) {
    case 0:
      亀.右を向く();
      亀.前に進む();
      break;
    default:
      亀.左を向く();
      亀.後に戻る();
      break;
  }
}
亀.左を向く();
亀.前に進む();`,
    generation: generation.selection,
  },
  typescriptChallengeI5SwitchThenIf: {
    title: '選んだ値を if で調べる',
    program: `const 亀 = new Turtle(<1-5>, 4);
let state = 5;
for (let i = 0; i < 2; i++) {
  switch (i) {
    case 0:
      state = 3;
      break;
    default:
      state = 1;
      break;
  }
  if (state < 3) {
    亀.左を向く();
  }
  亀.後に戻る();
}
亀.右を向く();`,
    generation: generation.selection,
  },
  typescriptChallengeI5SkippedElseIf: {
    title: '調べられない else if',
    program: `let x = <2-5>;
const n = 4;
if (n > 3) {
  x += 1;
} else if (n === 4) {
  x = 0;
} else {
  x = 6;
}
const y = x - 3;
const 亀 = new Turtle(x, y);
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
    generation: generation.selection,
  },
  typescriptChallengeI5IfInsideCase: {
    title: 'case の中でもう一度選ぶ',
    program: `const 亀 = new Turtle(<0-4>, 3);
for (let i = 0; i < 3; i++) {
  switch (i % 2) {
    case 0:
      if (i === 2) {
        亀.左を向く();
      } else {
        亀.右を向く();
      }
      break;
    default:
      亀.前に進む();
      break;
  }
  亀.前に進む();
}
亀.後に戻る();`,
    generation: generation.selection,
  },
  typescriptChallengeI5StateLoop: {
    title: '移り変わる状態',
    program: `const 亀 = new Turtle(<2-6>, 1);
let state = 1;
for (let i = 0; i < 3; i++) {
  switch (state) {
    case 1:
      亀.左を向く();
      state = 0;
      break;
    case 0:
      亀.前に進む();
      state = 2;
      break;
    default:
      亀.前に進む();
      state = 1;
      break;
  }
}
亀.右を向く();`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
