import { edits } from '../edits';
import { program } from '../program';

export const problems = {
  walkWhile: {
    title: '条件を満たす間進もう',
    program: program(`Turtle 亀(2, 1);
int remaining = 3;
while (remaining > 0) {
  亀.前に進む();
  remaining--;
}`),
  },
  walkFor: {
    title: '決まった回数進もう',
    program: program(`Turtle 亀(1, 2);
for (int i = 0; i < 3; i++) {
  亀.前に進む();
}`),
  },
  turnDuring: {
    title: '途中で向きを変えよう',
    program: program(`Turtle 亀(2, 2);
for (int i = 0; i < 3; i++) {
  if (i == 1) {
    亀.右を向く();
  }
  亀.前に進む();
}`),
  },
  stopDuring: {
    title: '繰り返しを途中で終えよう',
    program: program(`Turtle 亀(2, 1);
for (int i = 0; i < 4; i++) {
  if (i == 2) {
    break;
  }
  亀.前に進む();
}`),
  },
  skipDuring: {
    title: '途中の処理を飛ばそう',
    program: program(`Turtle 亀(2, 1);
for (int i = 0; i < 4; i++) {
  if (i == 2) {
    continue;
  }
  亀.前に進む();
}`),
  },
  twoLoops: {
    title: '繰り返しを組み合わせよう',
    program: program(`Turtle 亀(2, 1);
for (int side = 0; side < 2; side++) {
  for (int i = 0; i < 2; i++) {
    亀.前に進む();
  }
  亀.右を向く();
}`),
  },
  whileLimit: {
    title: '繰り返す条件を考えよう',
    program: program(`Turtle 亀(2, 2);
int i = 0;
while (i < 2) {
  亀.前に進む();
  i++;
}`),
    generation: edits('comparisonOperator'),
  },
  forLimit: {
    title: '繰り返す回数を考えよう',
    program: program(`Turtle 亀(2, 1);
for (int i = 1; i <= 3; i++) {
  亀.前に進む();
}`),
    generation: edits('comparisonOperator'),
  },
  sumEach: {
    title: '繰り返すたびに座標を変えよう',
    program: program(`int x = 3;
for (int i = 0; i < 2; i++) {
  x += 1;
}
Turtle 亀(x, 3);`),
    generation: edits('assignmentOperator'),
  },
  endEach: {
    title: '繰り返しの流れを考えよう（1）',
    program: program(`Turtle 亀(1, 2);
for (int i = 0; i < 3; i++) {
  if (i == 1) {
    break;
  }
  亀.前に進む();
}`),
    generation: edits('break'),
  },
  omitEach: {
    title: '繰り返しの流れを考えよう（2）',
    program: program(`Turtle 亀(1, 2);
for (int i = 0; i < 3; i++) {
  if (i == 1) {
    continue;
  }
  亀.右を向く();
}`),
    generation: edits('continue'),
  },
  whileCount: {
    title: '残り回数を追おう',
    program: program(`Turtle 亀(2, 1);
int steps = 3;
while (steps > 0) {
  亀.前に進む();
  steps--;
}`),
    generation: edits('comparisonOperator'),
  },
  forCount: {
    title: '回数と向きを確かめよう',
    program: program(`Turtle 亀(3, 3);
for (int i = 1; i <= 2; i++) {
  亀.左を向く();
}
亀.前に進む();`),
    generation: edits('comparisonOperator'),
  },
  branchTurn: {
    title: '繰り返しの中の条件を確かめよう',
    program: program(`Turtle 亀(3, 3);
for (int i = 0; i < 3; i++) {
  if (i == 1) {
    亀.左を向く();
  }
  亀.前に進む();
}`),
    generation: edits('comparisonOperator'),
  },
  earlyTurn: {
    title: '途中で変わる流れを追おう（1）',
    program: program(`Turtle 亀(3, 2);
for (int i = 0; i < 4; i++) {
  if (i == 1) {
    continue;
  }
  亀.前に進む();
}`),
    generation: edits('continue'),
  },
  lateTurn: {
    title: '途中で変わる流れを追おう（2）',
    program: program(`Turtle 亀(3, 2);
for (int i = 0; i < 4; i++) {
  if (i == 2) {
    break;
  }
  亀.左を向く();
}`),
    generation: edits('break'),
  },
  whileReverse: {
    title: '繰り返して後ろへ進もう',
    program: program(`Turtle 亀(1, 4);
int left = 2;
while (left > 0) {
  亀.後に戻る();
  left--;
}`),
    generation: edits('comparisonOperator'),
  },
  countTurns: {
    title: '繰り返して向きを変えよう',
    program: program(`Turtle 亀(2, 2);
for (int i = 0; i < 2; i++) {
  亀.右を向く();
}`),
    generation: edits('comparisonOperator'),
  },
  countOffset: {
    title: '繰り返しで位置を求めよう',
    program: program(`int x = 3;
for (int i = 0; i < 2; i++) {
  x -= 1;
}
Turtle 亀(x, 1);`),
    generation: edits('assignmentOperator'),
  },
  sumIndex: {
    title: '繰り返しの番号を使おう',
    program: program(`int y = 3;
for (int i = 1; i <= 2; i++) {
  y += i;
}
Turtle 亀(2, y);`),
    generation: edits('assignmentOperator'),
  },
  skipTurn: {
    title: '向きを変える回を調べよう',
    program: program(`Turtle 亀(3, 3);
for (int i = 0; i < 3; i++) {
  if (i == 1) {
    continue;
  }
  亀.左を向く();
}
亀.前に進む();`),
    generation: edits('continue'),
  },
  endTurn: {
    title: '回転と移動の順を追おう',
    program: program(`Turtle 亀(2, 3);
for (int i = 0; i < 3; i++) {
  if (i == 1) {
    break;
  }
  亀.右を向く();
  亀.前に進む();
}`),
    generation: edits('break'),
  },
  moveWhen: {
    title: '数を比べながら進もう',
    program: program(`Turtle 亀(2, 1);
for (int i = 1; i <= 3; i++) {
  if (i >= 2) {
    亀.前に進む();
  }
}`),
    generation: edits('comparisonOperator'),
  },
  shiftEach: {
    title: '二つの位置を一緒に変えよう',
    program: program(`int x = 2;
int y = 3;
for (int i = 0; i < 2; i++) {
  x++;
  y--;
}
Turtle 亀(x, y);`),
    generation: edits('updateOperator'),
  },
  traceCorner: {
    title: '角を曲がる順番を追おう',
    program: program(`Turtle 亀(2, 2);
for (int i = 0; i < 3; i++) {
  亀.前に進む();
  if (i == 1) {
    continue;
  }
  亀.右を向く();
}`),
    generation: edits('continue'),
  },
  pairLoop: {
    title: '二重ループの合計を追おう',
    program: program(`int x = 3;
for (int i = 0; i < 2; i++) {
  for (int j = 0; j <= i; j++) {
    x++;
  }
}
Turtle 亀(x, 1);`),
    generation: edits('updateOperator'),
  },
} as const;
