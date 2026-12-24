import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cDoubleLoop1: {
    title: '二重ループ(1)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  for (int i = 0; i < <2-5>; i++) {
    for (int j = 0; j < <1-3>; j++) {
      前に進む(t);
    }
    右を向く(t);
  }
  return 0;
}`,
  },
  cDoubleLoop3: {
    title: '二重ループ(2)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-3>);
  for (int i = <3-5>; i > 0; i--) {
    for (int j = 0; j < i; j++) {
      前に進む(t);
    }
    右を向く(t);
  }
  return 0;
}`,
  },
  cDoubleLoop4: {
    title: '二重ループ(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-3>);
  for (int i = <2-4>; i > 0; i--) {
    int j = i;
    while (j >= 0) {
      前に進む(t);
      j--;
    }
    右を向く(t);
  }
  return 0;
}`,
  },
  cDoubleLoop5: {
    title: '二重ループ(4)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, 0);
  for (int i = 0; i < 3; i++) {
    for (int j = <0-2>; j <= i; j++) {
      前に進む(t);
    }
    右を向く(t);
    for (int k = <0-2>; k < i; k++) {
      前に進む(t);
    }
    左を向く(t);
  }
  return 0;
}`,
  },
  cIf1: {
    title: 'if文を使おう(1)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-4>);
  for (int i = 0; i < <7-9>; i++) {
    前に進む(t);
    if (i % 3 == 2) {
      右を向く(t);
    }
  }
  return 0;
}`,
  },
  cIf2: {
    title: 'if文を使おう(2)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-4>);
  for (int i = 0; i < <4-6>; i++) {
    if (i >= 2) {
      右を向く(t);
    }
    前に進む(t);
  }
  return 0;
}`,
  },
  cIf3: {
    title: 'if文を使おう(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  for (int i = 0; i < <4-6>; i++) {
    前に進む(t);
    if (i % 2 == 0) {
      右を向く(t);
    } else {
      左を向く(t);
    }
  }
  return 0;
}`,
  },
  cIf5: {
    title: 'if文を使おう(4)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-4>);
  for (int i = 0; i < <2-4>; i++) {
    for (int j = 0; j < 2; j++) {
      if (j % 2 == 0) {
        前に進む(t);
      } else {
        右を向く(t);
      }
    }
    前に進む(t);
    左を向く(t);
  }
  return 0;
}`,
  },
  cChallengeI4InnerCountdown: {
    title: '内側で数え直す',
    program: `int main(void) {
  Turtle *t = new_turtle(<2-7>, <3-7>);
  for (int i = 0; i < 2; i++) {
    for (int j = <1-3>; j > 0; j--) {
      後に戻る(t);
    }
    右を向く(t);
  }
  前に進む(t);
  return 0;
}`,
    generation: generation.branches,
  },
  cChallengeI4EmptyInnerPass: {
    title: '空の内側ループ',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <2-6>);
  for (int i = 0; i < <2-4>; i++) {
    for (int j = 0; j < i; j++) {
      前に進む(t);
    }
    右を向く(t);
  }
  後に戻る(t);
  return 0;
}`,
    generation: generation.branches,
  },
  cChallengeI4GridAccumulator: {
    title: '二重ループの合計',
    program: `int main(void) {
  int sum = <0-3>;
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 2; j++) {
      sum += i + j;
    }
  }
  Turtle *t = new_turtle(sum, <1-4>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.branches,
  },
  cChallengeI4DependentStart: {
    title: '外側から始まる番号',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-3>);
  for (int i = 0; i < 2; i++) {
    for (int j = i; j < <2-4>; j++) {
      前に進む(t);
    }
    右を向く(t);
  }
  後に戻る(t);
  return 0;
}`,
    generation: generation.branches,
  },
  cChallengeI4UpdatedCondition: {
    title: '更新してから判定',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-7>);
  int n = 0;
  for (int i = 0; i < <3-5>; i++) {
    n++;
    if (n < 2) {
      右を向く(t);
    } else {
      前に進む(t);
    }
  }
  return 0;
}`,
    generation: generation.branches,
  },
  cChallengeI4IndependentConditions: {
    title: '二つの判定',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-7>);
  int state = 0;
  for (int i = 0; i < <2-4>; i++) {
    if (state == 0) {
      state = 1;
      右を向く(t);
    }
    if (state == 1) {
      前に進む(t);
    }
  }
  return 0;
}`,
    generation: generation.branches,
  },
  cChallengeI4NestedConditions: {
    title: '内側まで進む判定',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-2>, <0-6>);
  for (int i = 0; i < <3-5>; i++) {
    if (i > 0) {
      if (i == 1) {
        右を向く(t);
      } else {
        前に進む(t);
      }
    }
    前に進む(t);
  }
  return 0;
}`,
    generation: generation.branches,
  },
  cChallengeI4BranchAssignment: {
    title: '分岐で変わる値',
    program: `int main(void) {
  int x = <0-3>;
  for (int i = 0; i < 2; i++) {
    if (i == 0) {
      x += 2;
    } else {
      x--;
    }
  }
  Turtle *t = new_turtle(x, <0-6>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.branches,
  },
  cChallengeI4LaggedState: {
    title: '一つ前の値で判定',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-6>);
  int previous = 0;
  for (int i = 1; i < <4-6>; i++) {
    if (previous == 1) {
      右を向く(t);
    } else {
      前に進む(t);
    }
    previous = i;
  }
  return 0;
}`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
