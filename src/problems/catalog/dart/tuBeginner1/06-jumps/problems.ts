import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartBreak1: {
    title: 'break文を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-7>, <0-5>);
  while (true) {
    if (!t.canMoveForward()) {
      break;
    }
    t.forward();
  }
}`,
  },
  dartBreak2: {
    title: 'break文を使おう(2)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  while (true) {
    if (!t.canMoveForward()) {
      break;
    }
    t.forward();
    t.turnRight();
    if (!t.canMoveForward()) {
      break;
    }
    t.forward();
    t.turnLeft();
  }
}`,
  },
  dartBreak4: {
    title: 'break文を使おう(3)',
    program: `void main() {
  final t = Turtle(<3-6>, <3-6>);
  for (var i = 0; i < 3; i++) {
    while (true) {
      if (!t.canMoveForward()) {
        break;
      }
      t.forward();
    }
    t.turnLeft();
  }
}`,
  },
  dartBreak5: {
    title: 'break文を使おう(4)',
    program: `void main() {
  final t = Turtle(<4-6>, <4-6>);
  for (var i = 0; i < 3; i++) {
    for (var j = 0; j < 6; j++) {
      if (!t.canMoveForward()) {
        break;
      }
      t.forward();
      if (j % 3 == 0) {
        t.turnLeft();
      } else {
        t.turnRight();
      }
    }
    t.turnRight();
  }
}`,
  },
  dartContinue1: {
    title: 'continue文を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-7>, <0-3>);
  for (var i = 0; i < <3-5>; i++) {
    if (i == 1) {
      continue;
    }
    t.forward();
  }
}`,
  },
  dartContinue2: {
    title: 'continue文を使おう(2)',
    program: `void main() {
  final t = Turtle(<0-4>, <1-4>);
  for (var i = 0; i < <5-8>; i++) {
    if (i % 3 == 1) {
      t.turnRight();
      continue;
    }
    t.forward();
  }
}`,
  },
  dartContinue3: {
    title: 'continue文を使おう(3)',
    program: `void main() {
  final t = Turtle(<1-5>, <1-4>);
  for (var i = 0; i < 2; i++) {
    for (var j = i * 4; j < 8; j++) {
      if (j % 4 == 1) {
        t.turnRight();
        continue;
      } else if (j % 4 == 3) {
        t.turnLeft();
        continue;
      }
      t.forward();
    }
    t.turnLeft();
  }
}`,
  },
  dartContinue4: {
    title: 'continue文を使おう(4)',
    program: `void main() {
  final t = Turtle(<0-7>, <0-7>);
  for (var i = 0; i < 3; i++) {
    for (var j = i; j < 6; j++) {
      if (j % 2 == 0) {
        t.turnRight();
        continue;
      }
      if (t.canMoveForward()) {
        t.forward();
      }
    }
    t.turnLeft();
  }
}`,
  },
  dartChallengeI6ThresholdBreak: {
    title: '合計が届いたら終了',
    program: `void main() {
  var sum = 0;
  for (var i = 1; i < 5; i++) {
    sum += i;
    if (sum >= <2-7>) {
      break;
    }
  }
  final t = Turtle(sum, <0-6>);
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.jumps,
  },
  dartChallengeI6BreakAfterAction: {
    title: '動いた後に終了',
    program: `void main() {
  final t = Turtle(<0-6>, <0-3>);
  for (var i = 0; i < 5; i++) {
    t.forward();
    if (i == <1-4>) {
      break;
    }
  }
  t.backward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.jumps,
  },
  dartChallengeI6InnerBreak: {
    title: '内側だけを抜ける',
    program: `void main() {
  final t = Turtle(<0-5>, <0-6>);
  for (var i = 0; i < 2; i++) {
    for (var j = 0; j < 3; j++) {
      t.forward();
      if (j == i) {
        break;
      }
    }
    t.turnRight();
  }
}`,
    generation: generation.jumps,
  },
  dartChallengeI6SkippedSum: {
    title: '足さない回',
    program: `void main() {
  var sum = 0;
  for (var i = 1; i < 4; i++) {
    if (i == <1-4>) {
      continue;
    }
    sum += i;
  }
  final t = Turtle(sum, <0-6>);
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.jumps,
  },
  dartChallengeI6ProgressBeforeContinue: {
    title: '先に減らして次へ',
    program: `void main() {
  final t = Turtle(<0-6>, <0-3>);
  var remaining = <3-5>;
  while (remaining > 0) {
    remaining--;
    if (remaining == 1) {
      continue;
    }
    t.forward();
  }
  t.turnRight();
  t.forward();
}`,
    generation: generation.jumps,
  },
  dartChallengeI6SkipThenStop: {
    title: '飛ばしてから止める',
    program: `void main() {
  final t = Turtle(<0-6>, <0-4>);
  for (var i = 0; i < 5; i++) {
    if (i == 1) {
      continue;
    }
    if (i == <2-5>) {
      break;
    }
    t.forward();
  }
  t.turnRight();
  t.forward();
}`,
    generation: generation.jumps,
  },
  dartChallengeI6GuardedExit: {
    title: '抜ける直前に行う処理',
    program: `void main() {
  final t = Turtle(<0-5>, <3-6>);
  for (var i = 0; i < 4; i++) {
    if (!t.canMoveForward()) {
      t.turnRight();
      break;
    }
    t.forward();
  }
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.jumps,
  },
  dartChallengeI6SwitchAndLoopExit: {
    title: '選んだ後にループを抜ける',
    program: `void main() {
  final t = Turtle(<1-6>, <1-6>);
  for (var i = 0; i < 4; i++) {
    switch (i) {
      case 0:
        t.turnRight();
      default:
        t.forward();
    }
    if (i == 2) {
      break;
    }
    t.turnLeft();
  }
}`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
