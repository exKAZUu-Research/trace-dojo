import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartMethod2: {
    title: '関数を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-7>, <0-5>);
  twoSteps(t);
  turnBack(t);
  t.forward();
}

void twoSteps(Turtle t) {
  t.forward();
  t.forward();
}

void turnBack(Turtle t) {
  t.turnRight();
  t.turnRight();
}`,
  },
  dartMethod3: {
    title: '関数を使おう(2)',
    program: `void main() {
  final t = Turtle(0, 0);
  moveSteps(t, <2-6>);
  t.turnRight();
  moveSteps(t, <2-6>);
}

void moveSteps(Turtle t, int n) {
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}`,
  },
  dartMethod4: {
    title: '関数を使おう(3)',
    program: `void main() {
  final t = Turtle(<0-3>, <0-5>);
  twoSteps(t);
  t.turnRight();
  fourSteps(t);
}

void twoSteps(Turtle t) {
  t.forward();
  t.forward();
}

void fourSteps(Turtle t) {
  twoSteps(t);
  twoSteps(t);
}`,
  },
  dartMethod5: {
    title: '関数を使おう(4)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-6>);
  drawCorner(t);
  t.backward();
  t.backward();
  drawCorner(t);
}

void drawCorner(Turtle t) {
  for (var i = 0; i < 3; i++) {
    t.forward();
    t.turnRight();
  }
}`,
  },
  dartReturn1: {
    title: 'return文を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-7>, 0);
  final x = twice(<1-4>);
  moveSteps(t, x);
}

void moveSteps(Turtle t, int n) {
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}

int twice(int a) {
  return a * 2;
}`,
  },
  dartReturn2: {
    title: 'return文を使おう(2)',
    program: `void main() {
  final t = Turtle(0, <0-3>);
  var x = twice(<1-3>);
  moveSteps(t, x);
  t.turnRight();
  x = twice(x - 1);
  moveSteps(t, x);
}

void moveSteps(Turtle t, int n) {
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}

int twice(int a) {
  return a * 2;
}`,
  },
  dartReturn3: {
    title: 'return文を使おう(3)',
    program: `void main() {
  final t = Turtle(<0-7>, 0);
  moveSteps(t, add(1, <0-3>));
  moveSteps(t, add(1, 1));
}

void moveSteps(Turtle t, int n) {
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}

// => は、{ return a + b; } を短く書いたもの。
int add(int a, int b) => a + b;`,
  },
  dartReturn4: {
    title: 'return文を使おう(4)',
    program: `void main() {
  final t = Turtle(<0-3>, <2-5>);
  for (var i = 0; i < <2-4>; i++) {
    if (isEven(i)) {
      t.turnRight();
      twoSteps(t);
    } else {
      twoSteps(t);
      t.turnRight();
      t.turnRight();
    }
  }
}

void twoSteps(Turtle t) {
  t.forward();
  t.forward();
}

bool isEven(int a) {
  return a % 2 == 0;
}`,
  },
  dartChallengeI7ValueSnapshot: {
    title: '引数に渡した数',
    program: `void main() {
  final t = Turtle(<0-6>, <0-3>);
  var n = 1;
  advance(t, n);
  for (var i = 0; i < n; i++) {
    t.forward();
  }
  t.turnRight();
  t.forward();
}

void advance(Turtle t, int n) {
  n++;
  for (var j = 0; j < n; j++) {
    t.forward();
  }
}`,
    generation: generation.methods,
  },
  dartChallengeI7ObjectMutation: {
    title: '渡した亀の向き',
    program: `void main() {
  final t = Turtle(<0-5>, <1-5>);
  corner(t);
  t.forward();
  corner(t);
  t.backward();
}

void corner(Turtle t) {
  t.forward();
  t.turnRight();
  t.forward();
  t.backward();
}`,
    generation: generation.methods,
  },
  dartChallengeI7ReturnedBudget: {
    title: '使い残しを受け取る',
    program: `void main() {
  final t = Turtle(<0-3>, <0-6>);
  final remaining = consume(t, <2-5>);
  t.turnRight();
  for (var i = 0; i < remaining; i++) {
    t.forward();
  }
}

int consume(Turtle t, int budget) {
  t.forward();
  budget--;
  return budget;
}`,
    generation: generation.methods,
  },
  dartChallengeI7EarlyReturnGuard: {
    title: 'すぐに戻る関数',
    program: `void main() {
  final t = Turtle(<0-5>, <0-4>);
  guarded(t, 0);
  t.turnRight();
  guarded(t, 1);
  t.forward();
  t.turnLeft();
  t.forward();
}

void guarded(Turtle t, int count) {
  if (count == 0) {
    return;
  }
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.methods,
  },
  dartChallengeI7ArgumentOrder: {
    title: '二つの引数の順番',
    program: `void main() {
  final x = difference(<4-7>, 2);
  final y = difference(x, 1);
  final t = Turtle(x, y);
  t.forward();
  t.turnLeft();
  t.forward();
  t.turnRight();
  t.forward();
}

int difference(int left, int right) {
  final result = left - right;
  return result;
}`,
    generation: generation.methods,
  },
  dartChallengeI7NestedComposition: {
    title: '関数の中で決まる回数',
    program: `void main() {
  final t = Turtle(<0-6>, <0-3>);
  travel(t, <2-5>);
  t.turnRight();
  t.forward();
  t.turnLeft();
  t.forward();
}

void travel(Turtle t, int request) {
  final count = reduce(request);
  for (var i = 0; i < count; i++) {
    t.forward();
  }
}

int reduce(int n) {
  return n - 1;
}`,
    generation: generation.methods,
  },
  dartChallengeI7LocalShadow: {
    title: '同じ名前の別の変数',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  var count = 1;
  localWalk(t);
  t.turnRight();
  for (var i = 0; i < count; i++) {
    t.forward();
  }
}

void localWalk(Turtle t) {
  var count = 2;
  for (var j = 0; j < count; j++) {
    t.forward();
  }
  count = 0;
}`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
