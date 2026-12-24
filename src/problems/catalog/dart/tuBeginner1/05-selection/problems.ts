import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartElseIf1: {
    title: 'else if文を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-5>);
  for (var i = 0; i < <4-6>; i++) {
    if (i < 2) {
      t.forward();
    } else if (i == 2) {
      t.turnLeft();
    } else {
      t.backward();
    }
  }
}`,
  },
  dartElseIf2: {
    title: 'else if文を使おう(2)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-3>);
  for (var i = 0; i < <5-8>; i++) {
    if (i % 4 == 0) {
      t.forward();
    } else if (i % 4 == 1) {
      t.turnRight();
    } else if (i % 4 == 2) {
      t.forward();
    } else {
      t.turnLeft();
    }
  }
}`,
  },
  dartElseIf3: {
    title: 'else if文を使おう(3)',
    program: `void main() {
  final t = Turtle(<0-3>, <2-5>);
  for (var i = 0; i < 7; i++) {
    if (i < 2) {
      t.forward();
    } else if (i == 2) {
      t.turnLeft();
    } else if (i == <4-6>) {
      t.turnRight();
    } else {
      t.backward();
    }
  }
}`,
  },
  dartSwitch2: {
    title: 'switch文を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-3>);
  for (var i = 0; i < <5-8>; i++) {
    switch (i % 4) {
      case 1:
        t.turnRight();
      case 3:
        t.turnLeft();
      default:
        t.forward();
    }
  }
}`,
  },
  dartSwitch1: {
    title: 'switch文を使おう(2)',
    program: `void main() {
  final t = Turtle(<0-3>, <0-5>);
  for (var i = 0; i < <5-7>; i++) {
    switch (i) {
      case 0:
      case 1:
        t.forward();
      case 2:
        t.turnLeft();
      default:
        t.backward();
    }
  }
}`,
  },
  dartSwitch5: {
    title: 'switch文を使おう(3)',
    program: `void main() {
  final t = Turtle(<0-3>, <2-5>);
  for (var i = 0; i < <9-11>; i++) {
    switch (i % 6) {
      case 0:
        t.turnLeft();
      case 1:
      case 2:
        t.backward();
      case 3:
        t.turnRight();
      default:
        t.forward();
    }
  }
}`,
  },
  dartChallengeI5OverlappingRanges: {
    title: '先に成り立つ条件',
    program: `void main() {
  final t = Turtle(<0-6>, <0-4>);
  for (var n = 1; n < 4; n++) {
    if (n < 3) {
      t.forward();
    } else if (n < 4) {
      t.turnRight();
    } else {
      t.backward();
    }
  }
  t.forward();
}`,
    generation: generation.selection,
  },
  dartChallengeI5ComputedSelector: {
    title: '計算した番号で選ぶ',
    program: `void main() {
  final t = Turtle(<0-5>, <1-6>);
  var total = 0;
  for (var i = 1; i < 4; i++) {
    total += i;
    switch (total % 3) {
      case 0:
        t.forward();
      default:
        t.turnRight();
    }
  }
}`,
    generation: generation.selection,
  },
  dartChallengeI5GroupedState: {
    title: '選んで足す数',
    program: `void main() {
  var x = <0-3>;
  for (var n = 1; n < 4; n++) {
    switch (n) {
      case 1:
      case 3:
        x++;
      default:
        x += 2;
    }
  }
  final t = Turtle(x, <0-6>);
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.selection,
  },
  dartChallengeI5CaseSequence: {
    title: '一つの case に二つの命令',
    program: `void main() {
  final t = Turtle(<0-6>, <0-5>);
  for (var n = 0; n < 2; n++) {
    switch (n) {
      case 0:
        t.forward();
        t.turnLeft();
      default:
        t.backward();
        t.turnRight();
    }
  }
  t.forward();
}`,
    generation: generation.selection,
  },
  dartChallengeI5SwitchThenCondition: {
    title: '選んだ後に判定',
    program: `void main() {
  final t = Turtle(<0-5>, <0-7>);
  var state = 0;
  for (var i = 0; i < 2; i++) {
    switch (i) {
      case 0:
        state = 1;
      default:
        state = 2;
    }
    if (state == 1) {
      t.turnRight();
    }
    t.forward();
  }
}`,
    generation: generation.selection,
  },
  dartChallengeI5NestedSelection: {
    title: 'case の中の判定',
    program: `void main() {
  final t = Turtle(<0-4>, <0-6>);
  for (var i = 0; i < 3; i++) {
    switch (i % 2) {
      case 0:
        if (i == 0) {
          t.turnRight();
        } else {
          t.turnLeft();
        }
      default:
        t.forward();
    }
    t.forward();
  }
}`,
    generation: generation.selection,
  },
  dartChallengeI5StateCycle: {
    title: '巡る状態',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  var state = 0;
  for (var i = 0; i < 4; i++) {
    switch (state) {
      case 0:
        t.forward();
        state = 2;
      case 2:
        t.turnRight();
        state = 1;
      default:
        t.forward();
        state = 0;
    }
  }
}`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
