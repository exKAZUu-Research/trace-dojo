import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartDoubleLoop1: {
    title: '二重ループ(1)',
    program: `void main() {
  final t = Turtle(<0-5>, <2-5>);
  for (var i = 0; i < <2-4>; i++) {
    for (var j = 0; j < 2; j++) {
      t.forward();
    }
    t.turnRight();
  }
}`,
  },
  dartDoubleLoop3: {
    title: '二重ループ(2)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-4>);
  for (var i = <2-4>; i > 0; i--) {
    for (var j = 0; j < i; j++) {
      t.forward();
    }
    t.turnRight();
  }
}`,
  },
  dartDoubleLoop4: {
    title: '二重ループ(3)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-3>);
  for (var i = <2-4>; i > 0; i--) {
    var j = i;
    while (j >= 0) {
      t.forward();
      j--;
    }
    t.turnRight();
  }
}`,
  },
  dartDoubleLoop5: {
    title: '二重ループ(4)',
    program: `void main() {
  final t = Turtle(<0-4>, 0);
  for (var i = 0; i < 3; i++) {
    for (var j = <0-2>; j <= i; j++) {
      t.forward();
    }
    t.turnRight();
    for (var k = <0-2>; k < i; k++) {
      t.forward();
    }
    t.turnLeft();
  }
}`,
  },
  dartIf1: {
    title: 'if文を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-4>);
  for (var i = 0; i < <7-9>; i++) {
    t.forward();
    if (i % 3 == 2) {
      t.turnRight();
    }
  }
}`,
  },
  dartIf3: {
    title: 'if文を使おう(2)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-4>);
  for (var i = 0; i < <4-6>; i++) {
    t.forward();
    if (i % 2 == 0) {
      t.turnRight();
    } else {
      t.turnLeft();
    }
  }
}`,
  },
  dartIf5: {
    title: 'if文を使おう(3)',
    program: `void main() {
  final t = Turtle(<0-3>, <0-3>);
  for (var i = 0; i < <3-5>; i++) {
    for (var j = 0; j < 2; j++) {
      if (j % 2 == 0) {
        t.forward();
      } else {
        t.turnRight();
      }
    }
    t.forward();
    t.turnLeft();
  }
}`,
  },
  dartChallengeI4GridAccumulator: {
    title: '二重ループの合計',
    program: `void main() {
  var sum = 0;
  for (var i = 0; i < 2; i++) {
    for (var j = 0; j < 2; j++) {
      sum += i + j;
    }
  }
  final t = Turtle(sum, <0-6>);
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.branches,
  },
  dartChallengeI4DependentStart: {
    title: '外側から始まる番号',
    program: `void main() {
  final t = Turtle(<0-5>, <0-3>);
  for (var i = 0; i < 2; i++) {
    for (var j = i; j < <2-4>; j++) {
      t.forward();
    }
    t.turnRight();
  }
  t.backward();
}`,
    generation: generation.branches,
  },
  dartChallengeI4UpdatedCondition: {
    title: '更新してから判定',
    program: `void main() {
  final t = Turtle(<0-4>, <2-7>);
  var n = <0-2>;
  for (var i = 0; i < 4; i++) {
    n++;
    if (n < 3) {
      t.turnRight();
    } else {
      t.forward();
    }
  }
}`,
    generation: generation.branches,
  },
  dartChallengeI4IndependentConditions: {
    title: '続けて調べる二つの if',
    program: `void main() {
  final t = Turtle(<0-5>, <0-7>);
  var state = 0;
  for (var i = 0; i < 2; i++) {
    if (state == 0) {
      state = 1;
      t.turnRight();
    }
    if (state == 1) {
      t.forward();
    }
  }
}`,
    generation: generation.branches,
  },
  dartChallengeI4NestedConditions: {
    title: 'if の中の if',
    program: `void main() {
  final t = Turtle(<0-4>, <0-6>);
  for (var i = 0; i < 3; i++) {
    if (i > 0) {
      if (i == 1) {
        t.turnRight();
      } else {
        t.forward();
      }
    }
    t.forward();
  }
}`,
    generation: generation.branches,
  },
  dartChallengeI4BranchAssignment: {
    title: '分岐で変わる値',
    program: `void main() {
  var x = <1-6>;
  for (var i = 0; i < 2; i++) {
    if (i == 0) {
      x += 2;
    } else {
      x -= 3;
    }
  }
  final t = Turtle(x, <1-6>);
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.branches,
  },
  dartChallengeI4LaggedState: {
    title: '一つ前の値で判定',
    program: `void main() {
  final t = Turtle(<0-6>, <0-6>);
  var previous = 0;
  for (var i = 1; i < 4; i++) {
    if (previous == 1) {
      t.turnRight();
    } else {
      t.forward();
    }
    previous = i;
  }
}`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
