import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cBreak1: {
    title: 'break文を使おう(1)',
    program: `#include <stdbool.h>

int main(void) {
  Turtle *t = new_turtle(<0-7>, <0-4>);
  while (true) {
    if (!前に進めるか(t)) {
      break;
    }
    前に進む(t);
  }
  return 0;
}`,
  },
  cBreak2: {
    title: 'break文を使おう(2)',
    program: `#include <stdbool.h>

int main(void) {
  Turtle *t = new_turtle(<2-5>, <2-5>);
  while (true) {
    if (!前に進めるか(t)) {
      break;
    }
    前に進む(t);
    右を向く(t);
    if (!前に進めるか(t)) {
      break;
    }
    前に進む(t);
    左を向く(t);
  }
  return 0;
}`,
  },
  cBreak4: {
    title: 'break文を使おう(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<2-5>, <2-5>);
  for (int i = 0; i < 3; i++) {
    for (;;) {
      if (!前に進めるか(t)) {
        break;
      }
      前に進む(t);
    }
    左を向く(t);
  }
  return 0;
}`,
  },
  cBreak5: {
    title: 'break文を使おう(4)',
    program: `int main(void) {
  Turtle *t = new_turtle(<3-6>, <3-6>);
  for (int i = 0; i < 3; i++) {
    for (int j = 0; j < 6; j++) {
      if (!前に進めるか(t)) {
        break;
      }
      前に進む(t);
      if (j % 3 == 0) {
        左を向く(t);
      } else {
        右を向く(t);
      }
    }
    右を向く(t);
  }
  return 0;
}`,
  },
  cFlaggedBreak: {
    title: 'break文を使おう(5)',
    program: `#include <stdbool.h>

int main(void) {
  Turtle *t = new_turtle(<2-7>, <0-2>);
  bool done = false;
  while (!done) {
    for (int i = 0; i < 5; i++) {
      if (!前に進めるか(t)) {
        done = true;
        break;
      }
      前に進む(t);
    }
    右を向く(t);
  }
  return 0;
}`,
  },
  cContinue1: {
    title: 'continue文を使おう(1)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-7>, <0-3>);
  for (int i = 0; i < <3-5>; i++) {
    if (i == 0) {
      continue;
    }
    前に進む(t);
  }
  return 0;
}`,
  },
  cContinue2: {
    title: 'continue文を使おう(2)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-4>);
  for (int i = 0; i < <5-7>; i++) {
    if (i % <2-4> == 1) {
      右を向く(t);
      continue;
    }
    前に進む(t);
  }
  return 0;
}`,
  },
  cContinue3: {
    title: 'continue文を使おう(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  for (int i = 0; i < 2; i++) {
    for (int j = i * 4; j < 8; j++) {
      if (j % 4 == 1) {
        右を向く(t);
        continue;
      } else if (j % 4 == 3) {
        左を向く(t);
        continue;
      }
      前に進む(t);
    }
    左を向く(t);
  }
  return 0;
}`,
  },
  cContinue4: {
    title: 'continue文を使おう(4)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  for (int i = 0; i < 3; i++) {
    for (int j = i; j < 6; j++) {
      if (j % 2 == 0) {
        右を向く(t);
        continue;
      }
      if (前に進めるか(t)) {
        前に進む(t);
      }
    }
    左を向く(t);
  }
  return 0;
}`,
  },
  cChallengeI6ThresholdBreak: {
    title: '合計が届いたら終了',
    program: `int main(void) {
  int sum = 0;
  for (int i = 1; i < 5; i++) {
    sum += i;
    if (sum >= <3-5>) {
      break;
    }
  }
  Turtle *t = new_turtle(sum, <0-5>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.jumps,
  },
  cChallengeI6BreakBeforeAction: {
    title: '動く前のbreak',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  for (int i = 0; i < 4; i++) {
    if (i == <1-4>) {
      break;
    }
    前に進む(t);
  }
  右を向く(t);
  前に進む(t);
  左を向く(t);
  return 0;
}`,
    generation: generation.jumps,
  },
  cChallengeI6InnerBreak: {
    title: '内側だけを抜ける',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-6>);
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 3; j++) {
      前に進む(t);
      if (j == i) {
        break;
      }
    }
    右を向く(t);
  }
  return 0;
}`,
    generation: generation.jumps,
  },
  cChallengeI6SkippedSum: {
    title: '加えない回',
    program: `int main(void) {
  int sum = 0;
  for (int i = 1; i < 4; i++) {
    if (i == <1-4>) {
      continue;
    }
    sum += i;
  }
  Turtle *t = new_turtle(sum, <0-4>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.jumps,
  },
  cChallengeI6ProgressBeforeContinue: {
    title: '先に減らして次へ',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  int remaining = <2-5>;
  while (remaining > 0) {
    remaining--;
    if (remaining == 1) {
      continue;
    }
    前に進む(t);
  }
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.jumps,
  },
  cChallengeI6SkipThenStop: {
    title: '飛ばしてから止める',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  for (int i = 0; i < 5; i++) {
    if (i == 1) {
      continue;
    }
    if (i == <2-5>) {
      break;
    }
    前に進む(t);
  }
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.jumps,
  },
  cChallengeI6GuardedExit: {
    title: 'ループを抜ける直前の動作',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <3-6>);
  for (int i = 0; i < 4; i++) {
    if (!前に進めるか(t)) {
      右を向く(t);
      break;
    }
    前に進む(t);
  }
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.jumps,
  },
  cChallengeI6InnerContinue: {
    title: '内側の一回を飛ばす',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-6>);
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 2; j++) {
      if (j == i) {
        continue;
      }
      前に進む(t);
    }
    右を向く(t);
  }
  return 0;
}`,
    generation: generation.jumps,
  },
  cChallengeI6SwitchAndLoopExit: {
    title: 'switchの後でループを抜ける',
    program: `int main(void) {
  Turtle *t = new_turtle(<1-7>, <0-6>);
  for (int i = 0; i < 4; i++) {
    switch (i) {
    case 0:
      右を向く(t);
      break;
    default:
      前に進む(t);
      break;
    }
    if (i == <1-4>) {
      break;
    }
    左を向く(t);
  }
  return 0;
}`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
