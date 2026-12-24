import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cWhile1: {
    title: 'while文を使おう(1)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-7>, <0-3>);
  int i = 0;
  while (i < <3-5>) {
    前に進む(亀);
    i++;
  }
  return 0;
}`,
  },
  cWhile2: {
    title: 'while文を使おう(2)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-7>, 6);
  int n = <3-6>;
  while (n > 0) {
    後に戻る(亀);
    n--;
  }
  return 0;
}`,
  },
  cWhile3: {
    title: 'while文を使おう(3)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-6>, <0-6>);
  int i = 0;
  while (i < <2-4>) {
    i++;
    前に進む(亀);
    右を向く(亀);
  }
  return 0;
}`,
  },
  cWhile4: {
    title: 'while文を使おう(4)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-5>, <0-5>);
  右を向く(亀);
  int i = <1-3>;
  while (i < 4) {
    前に進む(亀);
    前に進む(亀);
    左を向く(亀);
    i++;
  }
  return 0;
}`,
  },
  cWhile5: {
    title: 'while文を使おう(5)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-4>, <0-4>);
  int i = <1-3>;
  do {
    前に進む(亀);
    右を向く(亀);
    前に進む(亀);
    左を向く(亀);
    i++;
  } while (i < 3);
  return 0;
}`,
  },
  cFor1: {
    title: 'for文を使おう(1)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-7>, <0-3>);
  for (int i = 0; i < <3-5>; i++) {
    前に進む(亀);
  }
  return 0;
}`,
  },
  cFor2: {
    title: 'for文を使おう(2)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-6>, <0-6>);
  for (int i = <1-3>; i <= 4; i++) {
    前に進む(亀);
    右を向く(亀);
  }
  return 0;
}`,
  },
  cFor4: {
    title: 'for文を使おう(3)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-5>, <0-5>);
  int i = <0-2>;
  for (; i < 3;) {
    前に進む(亀);
    右を向く(亀);
    i++;
  }
  後に戻る(亀);
  return 0;
}`,
  },
  cFor5: {
    title: 'for文を使おう(4)',
    program: `int main(void) {
  int x = 0;
  for (int i = 2; i <= <3-6>; i++) {
    x += i;
  }
  x /= 3;
  Turtle *亀 = new_turtle(x + 1, <0-6>);
  前に進む(亀);
  return 0;
}`,
  },
  cFor6: {
    title: 'for文を使おう(5)',
    program: `int main(void) {
  int a = <0-4>;
  int b = 100;
  for (int i = <3-7>; i > 0; i--) {
    a += i;
    b -= i;
  }
  a /= 4;
  b /= 5;
  Turtle *亀 = new_turtle(a % 6, b % 6);
  前に進む(亀);
  return 0;
}`,
  },
  cFor7: {
    title: 'for文を使おう(6)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<2-5>, <0-4>);
  int sum = 0;
  for (int i = 1; i <= <4-6>; i++) {
    sum += i;
    前に進む(亀);
    左を向く(亀);
  }
  for (int i = sum / 4; i >= 0; i--) {
    前に進む(亀);
    前に進む(亀);
    右を向く(亀);
  }
  return 0;
}`,
  },
  cChallengeI3StrideCounter: {
    title: '飛び飛びに数える',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  for (int i = 0; i < <3-7>; i += 2) {
    前に進む(t);
    右を向く(t);
  }
  後に戻る(t);
  return 0;
}`,
    generation: generation.loops,
  },
  cChallengeI3ConsumedBudget: {
    title: '使うと減る残り',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-4>);
  int budget = <5-7>;
  while (budget > 0) {
    前に進む(t);
    budget -= 2;
  }
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.loops,
  },
  cChallengeI3MultiplicativeStop: {
    title: '掛けて増えるカウンター',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-4>);
  int n = 1;
  while (n < 8) {
    前に進む(t);
    n *= 2;
  }
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.loops,
  },
  cChallengeI3ChainedLoops: {
    title: '続けて使うカウンター',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  int n = <3-5>;
  while (n > 1) {
    前に進む(t);
    n--;
  }
  右を向く(t);
  while (n < 3) {
    前に進む(t);
    n++;
  }
  return 0;
}`,
    generation: generation.loops,
  },
  cChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `int main(void) {
  Turtle *t = new_turtle(<1-7>, <0-4>);
  int i = 0;
  int limit = <4-6>;
  while (i < limit) {
    前に進む(t);
    i++;
    limit--;
  }
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.loops,
  },
  cChallengeI3RemainderOrigin: {
    title: '合計の商と余り',
    program: `int main(void) {
  int sum = <1-5>;
  for (int i = 1; i <= 2; i++) {
    sum += i * 2;
  }
  int x = sum % 3;
  int y = sum / 3;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.loops,
  },
  cChallengeI3ZeroPassSection: {
    title: '実行されない区間',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-6>);
  前に進む(t);
  for (int i = 3; i < 2; i++) {
    後に戻る(t);
  }
  右を向く(t);
  for (int j = 0; j < <2-4>; j++) {
    前に進む(t);
  }
  左を向く(t);
  return 0;
}`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
