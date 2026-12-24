import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartWhile1: {
    title: 'while文を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-7>, <0-3>);
  var i = 0;
  while (i < <3-5>) {
    t.forward();
    i++;
  }
}`,
  },
  dartWhile2: {
    title: 'while文を使おう(2)',
    program: `void main() {
  final t = Turtle(<0-7>, 6);
  var n = <3-6>;
  while (n > 0) {
    t.backward();
    n--;
  }
}`,
  },
  dartWhile3: {
    title: 'while文を使おう(3)',
    program: `void main() {
  final t = Turtle(<0-6>, <1-6>);
  var i = 0;
  while (i < <2-5>) {
    i++;
    t.forward();
    t.turnRight();
  }
}`,
  },
  dartWhile5: {
    title: 'while文を使おう(4)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-4>);
  var i = <0-2>;
  while (i < 3) {
    t.forward();
    t.turnRight();
    t.forward();
    t.turnLeft();
    i++;
  }
}`,
  },
  dartFor1: {
    title: 'for文を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-7>, <0-3>);
  for (var i = 0; i < <3-5>; i++) {
    t.forward();
  }
}`,
  },
  dartFor4: {
    title: 'for文を使おう(2)',
    program: `void main() {
  final t = Turtle(<1-5>, <1-5>);
  for (var i = <1-3>; i < 4; i++) {
    t.forward();
    t.turnRight();
  }
  t.backward();
}`,
  },
  dartFor5: {
    title: 'for文を使おう(3)',
    program: `void main() {
  var x = 0;
  for (var i = 2; i <= <3-6>; i++) {
    x += i;
  }
  x ~/= 3;
  final t = Turtle(x + 1, <0-6>);
  t.forward();
}`,
  },
  dartFor6: {
    title: 'for文を使おう(4)',
    program: `void main() {
  var a = 0;
  var b = 100;
  for (var i = <3-7>; i > 0; i--) {
    a += i;
    b -= i;
  }
  a ~/= 4;
  b ~/= 5;
  final t = Turtle(a % 6, b % 6);
  t.forward();
}`,
  },
  dartFor7: {
    title: 'for文を使おう(5)',
    program: `void main() {
  final t = Turtle(<2-5>, <0-4>);
  var sum = 0;
  for (var i = 1; i <= <4-6>; i++) {
    sum += i;
    t.forward();
    t.turnLeft();
  }
  for (var i = sum ~/ 4; i >= 0; i--) {
    t.forward();
    t.forward();
    t.turnRight();
  }
}`,
  },
  dartChallengeI3StrideCounter: {
    title: '飛び飛びに数える',
    program: `void main() {
  final t = Turtle(<1-5>, <1-5>);
  for (var i = 0; i < <3-7>; i += 2) {
    t.forward();
    t.turnRight();
  }
  t.backward();
}`,
    generation: generation.loops,
  },
  dartChallengeI3ConsumedBudget: {
    title: 'まとめて使う残り',
    program: `void main() {
  final t = Turtle(<0-6>, <0-3>);
  var budget = <3-8>;
  while (budget > 0) {
    t.forward();
    budget -= 2;
  }
  t.turnRight();
  t.forward();
}`,
    generation: generation.loops,
  },
  dartChallengeI3MultiplicativeStop: {
    title: '掛け算で増えるカウンター',
    program: `void main() {
  final t = Turtle(<0-6>, <0-3>);
  var n = <1-4>;
  while (n < 10) {
    t.forward();
    n *= 2;
  }
  t.turnRight();
  t.forward();
}`,
    generation: generation.loops,
  },
  dartChallengeI3ChainedLoops: {
    title: '続けて使うカウンター',
    program: `void main() {
  final t = Turtle(<0-5>, <0-4>);
  var n = <3-5>;
  while (n > 1) {
    t.forward();
    n--;
  }
  t.turnRight();
  while (n < 3) {
    t.forward();
    n++;
  }
}`,
    generation: generation.loops,
  },
  dartChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `void main() {
  final t = Turtle(<1-7>, <0-3>);
  var i = 0;
  var limit = <3-7>;
  while (i < limit) {
    t.forward();
    i++;
    limit--;
  }
  t.turnLeft();
  t.forward();
}`,
    generation: generation.loops,
  },
  dartChallengeI3RemainderOrigin: {
    title: '合計の商と余り',
    program: `void main() {
  var sum = <1-6>;
  for (var i = 1; i <= 2; i++) {
    sum += i * 2;
  }
  final x = sum % 4;
  final y = sum ~/ 4;
  final t = Turtle(x, y);
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.loops,
  },
  dartChallengeI3ZeroPassSection: {
    title: '条件が決める繰り返しの回数',
    program: `void main() {
  final t = Turtle(<0-5>, <1-6>);
  t.forward();
  for (var i = 3; i < 2; i++) {
    t.backward();
  }
  t.turnRight();
  for (var j = 0; j < 2; j++) {
    t.forward();
  }
  t.turnLeft();
}`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
