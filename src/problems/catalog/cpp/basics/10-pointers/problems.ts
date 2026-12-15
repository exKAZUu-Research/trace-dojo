import { edits } from '../edits';
import { program } from '../program';

const point = `struct Point {
  int x;
  int y;
};`;

const change = `void change(int* value, int amount) {
  *value += amount;
}`;

export const problems = {
  readAddress: {
    title: 'アドレスから値を読み取ろう',
    program: program(`int x = 2;
int* target = &x;
x = 4;
int y = *target;
Turtle 亀(1, y);`),
  },
  writeAddress: {
    title: '指し先の値を変えよう',
    program: program(`int x = 2;
int* target = &x;
*target = 5;
Turtle 亀(x, 3);`),
  },
  redirect: {
    title: 'ポインタの指し先を切り替えよう',
    program: program(`int x = 1;
int y = 2;
int* target = &x;
*target += 1;
target = &y;
*target += 2;
Turtle 亀(x, y);`),
  },
  pointerArgument: {
    title: '関数にアドレスを渡そう',
    program: program(
      `int distance = 1;
change(&distance, 3);
Turtle 亀(2, distance);`,
      [],
      change
    ),
  },
  pointPointer: {
    title: 'ポインタで構造体を操作しよう',
    program: program(
      `Point start{1, 3};
Point* target = &start;
target->x += 2;
Turtle 亀(start.x, target->y);`,
      [],
      point
    ),
  },
  pointerRead: {
    title: '指し先から位置を求めよう',
    program: program(`int x = 3;
int y = 4;
int* target = &y;
Turtle 亀(*target, x);`),
    generation: edits('variableReference'),
  },
  pointerDelta: {
    title: '指し先を調整しよう',
    program: program(`int distance = 3;
int* target = &distance;
*target -= 2;
Turtle 亀(distance, 2);`),
    generation: edits('assignmentOperator'),
  },
  pointerSelect: {
    title: '変更される値を追おう',
    program: program(`int x = 2;
int y = 3;
int* target = &x;
*target = 5;
Turtle 亀(x, y);`),
    generation: edits('variableReference'),
  },
  pointerFunction: {
    title: '関数の中で指し先の値を変えよう',
    program: program(
      `int position = 3;
change(&position, 2);
Turtle 亀(3, position);`,
      [],
      change
    ),
    generation: edits('assignmentOperator'),
  },
  pointerMember: {
    title: '地点の属性を調べよう',
    program: program(
      `Point mark{5, 2};
Point* target = &mark;
int x = target->y;
Turtle 亀(x, 1);`,
      [],
      point
    ),
    generation: edits('member'),
  },
  pointerSource: {
    title: '参照する位置を確かめよう',
    program: program(`int width = 4;
int height = 1;
int* measure = &width;
int distance = *measure;
Turtle 亀(height, distance);`),
    generation: edits('variableReference'),
  },
  pointerWrite: {
    title: '書き込み先を確かめよう',
    program: program(`int x = 3;
int y = 4;
int* target = &y;
*target = 1;
Turtle 亀(x, y);`),
    generation: edits('variableReference'),
  },
  repoint: {
    title: '指し先を変えて更新しよう',
    program: program(`int x = 3;
int y = 2;
int* target = &x;
*target += 2;
target = &y;
*target -= 1;
Turtle 亀(x, y);`),
    generation: edits('assignmentOperator'),
  },
  parameterWrite: {
    title: 'アドレスを使った更新を追おう',
    program: program(
      `int x = 3;
int y = 2;
change(&x, 1);
change(&y, 2);
Turtle 亀(x, y);`,
      [],
      change
    ),
    generation: edits('assignmentOperator'),
  },
  memberWrite: {
    title: '構造体に書き込む位置を調べよう',
    program: program(
      `Point stop{2, 3};
Point* target = &stop;
target->x = 4;
Turtle 亀(stop.x, stop.y);`,
      [],
      point
    ),
    generation: edits('member'),
  },
  readTarget: {
    title: '値を取り出す位置を確かめよう',
    program: program(`int first = 1;
int last = 4;
int* position = &last;
Turtle 亀(first, *position);`),
    generation: edits('variableReference'),
  },
  shiftTarget: {
    title: '指し先の値を動かそう',
    program: program(`int x = 3;
int* target = &x;
*target += 1;
Turtle 亀(x, 4);`),
    generation: edits('assignmentOperator'),
  },
  chooseField: {
    title: 'ポインタを使って属性を読もう',
    program: program(
      `Point stop{3, 5};
Point* target = &stop;
Turtle 亀(target->y, target->x);`,
      [],
      point
    ),
    generation: edits('member'),
  },
  storeAddress: {
    title: '指し先の値とコピーを比べよう',
    program: program(`int x = 1;
int y = 2;
int* current = &x;
int before = *current;
*current += 1;
Turtle 亀(before, *current + y);`),
    generation: edits('variableReference'),
  },
  writeThrough: {
    title: '変更した後に指し先を変えよう',
    program: program(`int x = 1;
int y = 3;
int* target = &y;
*target = 2;
target = &x;
*target += 1;
Turtle 亀(x, y);`),
    generation: edits('variableReference'),
  },
  changeTwice: {
    title: '関数とポインタを組み合わせよう',
    program: program(
      `int distance = 3;
int* target = &distance;
change(target, 1);
*target -= 2;
Turtle 亀(distance, 1);`,
      [],
      change
    ),
    generation: edits('assignmentOperator'),
  },
  linkedFields: {
    title: '地点の二つの属性を組み合わせよう',
    program: program(
      `Point goal{2, 1};
Point* target = &goal;
target->y += target->x;
Turtle 亀(goal.x, goal.y);`,
      [],
      point
    ),
    generation: edits('member'),
  },
  copiedPointer: {
    title: '二つのポインタを追おう',
    program: program(`int x = 2;
int y = 1;
int* first = &x;
int* second = first;
first = &y;
*first += 1;
*second += 2;
Turtle 亀(x, y);`),
    generation: edits('variableReference'),
  },
  swapTargets: {
    title: '指し先を順に渡そう',
    program: program(
      `int x = 2;
int y = 3;
int* target = &x;
change(target, 1);
target = &y;
change(target, x);
Turtle 亀(x, y);`,
      [],
      change
    ),
    generation: edits('assignmentOperator'),
  },
  moveByPoint: {
    title: '地点の更新と分岐を追おう',
    program: program(
      `Point position{2, 3};
Point* target = &position;
target->x += 1;
Turtle 亀(position.x, position.y);
if (target->x == target->y) {
  亀.右を向く();
}
亀.前に進む();`,
      [],
      point
    ),
    generation: edits('member'),
  },
} as const;
