import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cElseIf1: {
    title: 'else if文を使おう(1)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-5>);
  for (int i = 0; i < <4-7>; i++) {
    if (i < 2) {
      前に進む(t);
    } else if (i == 2) {
      左を向く(t);
    } else {
      後に戻る(t);
    }
  }
  return 0;
}`,
  },
  cElseIf2: {
    title: 'else if文を使おう(2)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-4>);
  for (int i = 0; i < <5-8>; i++) {
    if (i % 4 == 0) {
      前に進む(t);
    } else if (i % 4 == 1) {
      右を向く(t);
    } else if (i % 4 == 2) {
      前に進む(t);
    } else {
      左を向く(t);
    }
  }
  return 0;
}`,
  },
  cElseIf3: {
    title: 'else if文を使おう(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  for (int i = 0; i < 7; i++) {
    if (i < 2) {
      前に進む(t);
    } else if (i == 2) {
      左を向く(t);
    } else if (i == <4-6>) {
      右を向く(t);
    } else {
      後に戻る(t);
    }
  }
  return 0;
}`,
  },
  cElseIf4: {
    title: 'else if文を使おう(4)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-6>);
  for (int i = 0; i < <6-8>; i++) {
    int r = i % 5;
    if (r == 0) {
      前に進む(t);
    } else if (r == 1) {
      左を向く(t);
    } else if (r == 2) {
      後に戻る(t);
    } else {
      右を向く(t);
    }
  }
  return 0;
}`,
  },
  cSwitch1: {
    title: 'switch文を使おう(1)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-5>);
  for (int i = 0; i < <5-8>; i++) {
    switch (i) {
    case 0:
    case 1:
      前に進む(t);
      break;
    case 2:
      左を向く(t);
      break;
    default:
      後に戻る(t);
      break;
    }
  }
  return 0;
}`,
  },
  cSwitch2: {
    title: 'switch文を使おう(2)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-4>);
  for (int i = 0; i < <5-8>; i++) {
    switch (i % 4) {
    case 1:
      右を向く(t);
      break;
    case 3:
      左を向く(t);
      break;
    default:
      前に進む(t);
      break;
    }
  }
  return 0;
}`,
  },
  cSwitch3: {
    title: 'switch文を使おう(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  for (int i = 0; i < <4-6>; i++) {
    switch (i) {
    case 0:
      前に進む(t);
      // fall through
    case 1:
      前に進む(t);
      break;
    case 2:
      左を向く(t);
      break;
    default:
      後に戻る(t);
      break;
    }
  }
  return 0;
}`,
  },
  cSwitch4: {
    title: 'switch文を使おう(4)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-3>);
  for (int i = 0; i < <4-7>; i++) {
    switch (i) {
    case 1:
      右を向く(t);
      break;
    case 3:
      左を向く(t);
      break;
    }
    前に進む(t);
  }
  return 0;
}`,
  },
  cChallengeI5OverlappingRanges: {
    title: '重なる条件',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-5>);
  for (int n = 1; n < 4; n++) {
    if (n < 3) {
      前に進む(t);
    } else if (n < 4) {
      右を向く(t);
    } else {
      後に戻る(t);
    }
  }
  前に進む(t);
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5DescendingCategories: {
    title: '減りながら分岐',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-5>);
  for (int n = 3; n > 0; n--) {
    if (n > 2) {
      前に進む(t);
      右を向く(t);
    } else if (n == 2) {
      前に進む(t);
    } else {
      左を向く(t);
      前に進む(t);
    }
  }
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5ComputedSelector: {
    title: '計算した番号で選ぶ',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <1-6>);
  int total = 0;
  for (int i = 1; i < 4; i++) {
    total += i;
    switch (total % 3) {
    case 0:
      前に進む(t);
      break;
    default:
      右を向く(t);
      break;
    }
  }
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5GroupedState: {
    title: 'まとめられた番号',
    program: `int main(void) {
  int x = <0-3>;
  for (int n = 1; n < 4; n++) {
    switch (n) {
    case 1:
    case 3:
      x++;
      break;
    default:
      x += 2;
      break;
    }
  }
  Turtle *t = new_turtle(x, <0-4>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5DefaultTransition: {
    title: '既定から次の状態へ',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-7>);
  int state = 4;
  for (int i = 0; i < 2; i++) {
    switch (state) {
    case 1:
      前に進む(t);
      break;
    default:
      state = 1;
      右を向く(t);
      break;
    }
  }
  前に進む(t);
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5CaseSequence: {
    title: '一つのケースの二命令',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-5>);
  for (int n = 0; n < 2; n++) {
    switch (n) {
    case 0:
      前に進む(t);
      左を向く(t);
      break;
    default:
      後に戻る(t);
      右を向く(t);
      break;
    }
  }
  前に進む(t);
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5SwitchThenCondition: {
    title: '選んだ後に判定',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-7>);
  int state = 0;
  for (int i = 0; i < 2; i++) {
    switch (i) {
    case 0:
      state = 1;
      break;
    default:
      state = 2;
      break;
    }
    if (state == 1) {
      右を向く(t);
    }
    前に進む(t);
  }
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5AssignmentPriority: {
    title: '先に成立する条件',
    program: `int main(void) {
  int x = <1-4>;
  int n = 2;
  if (n <= 2) {
    x += n;
  } else if (n == 2) {
    x = 1;
  } else {
    x = 4;
  }
  int y = x - 1;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  後に戻る(t);
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5NestedSelection: {
    title: 'ケースの中の判定',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-6>);
  for (int i = 0; i < 3; i++) {
    switch (i % 2) {
    case 0:
      if (i == 0) {
        右を向く(t);
      } else {
        左を向く(t);
      }
      break;
    default:
      前に進む(t);
      break;
    }
    前に進む(t);
  }
  return 0;
}`,
    generation: generation.selection,
  },
  cChallengeI5StateCycle: {
    title: '巡る状態',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-6>);
  int state = 0;
  for (int i = 0; i < 3; i++) {
    switch (state) {
    case 0:
      前に進む(t);
      state = 2;
      break;
    case 2:
      右を向く(t);
      state = 1;
      break;
    default:
      前に進む(t);
      state = 0;
      break;
    }
  }
  return 0;
}`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
