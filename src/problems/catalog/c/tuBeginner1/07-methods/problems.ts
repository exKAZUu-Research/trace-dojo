import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cMethod1: {
    title: '関数を使おう(1)',
    program: `void 二歩前に進める(Turtle *t) {
  前に進む(t);
  前に進む(t);
}

void 三歩前に進める(Turtle *t) {
  前に進む(t);
  前に進む(t);
  前に進む(t);
}

int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-5>);
  二歩前に進める(t);
  右を向く(t);
  三歩前に進める(t);
  return 0;
}`,
  },
  cMethod3: {
    title: '関数を使おう(2)',
    program: `void N歩前に進める(Turtle *t, int n) {
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-3>);
  N歩前に進める(t, <3-5>);
  右を向く(t);
  N歩前に進める(t, 2);
  return 0;
}`,
  },
  cMethod4: {
    title: '関数を使おう(3)',
    program: `void 二歩前に進める(Turtle *t) {
  前に進む(t);
  前に進む(t);
}

void 四歩前に進める(Turtle *t) {
  二歩前に進める(t);
  二歩前に進める(t);
}

int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-5>);
  二歩前に進める(t);
  右を向く(t);
  四歩前に進める(t);
  return 0;
}`,
  },
  cMethod5: {
    title: '関数を使おう(4)',
    program: `void 角を描く(Turtle *t, int a, int b);

int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-3>);
  角を描く(t, 2, <2-4>);
  後に戻る(t);
  角を描く(t, <2-4>, 1);
  return 0;
}

void 角を描く(Turtle *t, int a, int b) {
  for (int i = 0; i < a; i++) {
    前に進む(t);
  }
  右を向く(t);
  for (int i = 0; i < b; i++) {
    前に進む(t);
  }
  右を向く(t);
}`,
  },
  cReturn1: {
    title: 'return文を使おう(1)',
    program: `int 二倍する(int a) {
  return a * 2;
}

void N歩前に進める(Turtle *t, int n) {
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-7>, 0);
  int x = 二倍する(<1-4>);
  N歩前に進める(t, x);
  return 0;
}`,
  },
  cReturn2: {
    title: 'return文を使おう(2)',
    program: `int 二倍する(int a) {
  return a * 2;
}

void N歩前に進める(Turtle *t, int n) {
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(0, <0-3>);
  int x = 二倍する(<1-3>);
  N歩前に進める(t, x);
  右を向く(t);
  x = 二倍する(x - 1);
  N歩前に進める(t, x);
  return 0;
}`,
  },
  cReturn3: {
    title: 'return文を使おう(3)',
    program: `int 加算する(int a, int b) {
  return a + b;
}

void N歩前に進める(Turtle *t, int n) {
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-7>, 0);
  N歩前に進める(t, 加算する(1, <0-3>));
  N歩前に進める(t, 加算する(1, 2));
  return 0;
}`,
  },
  cReturn4: {
    title: 'return文を使おう(4)',
    program: `#include <stdbool.h>

bool 偶数か(int a) {
  return a % 2 == 0;
}

void 二歩前に進める(Turtle *t) {
  前に進む(t);
  前に進む(t);
}

int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-3>);
  for (int i = 0; i < <3-5>; i++) {
    if (偶数か(i)) {
      右を向く(t);
      二歩前に進める(t);
    } else {
      二歩前に進める(t);
      右を向く(t);
      右を向く(t);
    }
  }
  return 0;
}`,
  },
  cEarlyReturn: {
    title: 'return文を使おう(5)',
    program: `int 大きい方(int a, int b) {
  if (a > b) {
    return a;
  }
  return b;
}

void N歩前に進める(Turtle *t, int n) {
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-3>);
  N歩前に進める(t, 大きい方(<2-4>, 1));
  右を向く(t);
  N歩前に進める(t, 大きい方(1, <2-4>));
  return 0;
}`,
  },
  cChallengeI7ValueSnapshot: {
    title: '引数に渡した値',
    program: `void advance(Turtle *t, int n) {
  n++;
  for (int j = 0; j < n; j++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, 1);
  int n = <1-3>;
  advance(t, n);
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.methods,
  },
  cChallengeI7ObjectMutation: {
    title: '関数に渡した亀の状態',
    program: `void corner(Turtle *t) {
  前に進む(t);
  右を向く(t);
  前に進む(t);
  後に戻る(t);
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  corner(t);
  前に進む(t);
  corner(t);
  後に戻る(t);
  return 0;
}`,
    generation: generation.methods,
  },
  cChallengeI7ReturnedBudget: {
    title: '返された残り',
    program: `int consume(Turtle *t, int budget) {
  前に進む(t);
  budget--;
  return budget;
}

int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-6>);
  int remaining = consume(t, <3-5>);
  右を向く(t);
  for (int i = 0; i < remaining; i++) {
    前に進む(t);
  }
  return 0;
}`,
    generation: generation.methods,
  },
  cChallengeI7EarlyReturnGuard: {
    title: 'すぐ戻る呼び出し',
    program: `void guarded(Turtle *t, int enabled) {
  if (enabled == 0) {
    return;
  }
  前に進む(t);
  左を向く(t);
  前に進む(t);
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  guarded(t, 0);
  右を向く(t);
  guarded(t, 1);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.methods,
  },
  cChallengeI7ArgumentOrder: {
    title: '二つの引数の順番',
    program: `int difference(int left, int right) {
  int result = left - right;
  return result;
}

int main(void) {
  int x = difference(<4-7>, 2);
  int y = difference(x, 1);
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.methods,
  },
  cChallengeI7NestedComposition: {
    title: '戻り値を次の呼び出しへ',
    program: `int reduce(int n) {
  return n - 1;
}

void travel(Turtle *t, int request) {
  int count = reduce(request);
  for (int i = 0; i < count; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-3>);
  travel(t, <2-5>);
  右を向く(t);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.methods,
  },
  cChallengeI7LocalShadow: {
    title: '同じ名前の別の変数',
    program: `void localWalk(Turtle *t) {
  int count = 2;
  for (int j = 0; j < count; j++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  int count = <1-3>;
  localWalk(t);
  右を向く(t);
  for (int i = 0; i < count; i++) {
    前に進む(t);
  }
  return 0;
}`,
    generation: generation.methods,
  },
  cChallengeI7PredicateAction: {
    title: '判定を返す関数',
    program: `#include <stdbool.h>

bool reaches(int value, int target) {
  return value == target;
}

int main(void) {
  Turtle *t = new_turtle(<1-5>, <0-5>);
  for (int i = 1; i < 4; i++) {
    bool turn = reaches(i, <1-4>);
    if (turn) {
      右を向く(t);
    } else {
      前に進む(t);
    }
  }
  後に戻る(t);
  return 0;
}`,
    generation: generation.methods,
  },
  cChallengeI7CarriedReturn: {
    title: '戻り値をもう一度渡す',
    program: `int next(int n) {
  int result = n + 1;
  return result;
}

int main(void) {
  Turtle *t = new_turtle(<1-7>, <0-3>);
  int count = next(<0-3>);
  count = next(count);
  for (int i = 0; i < count; i++) {
    前に進む(t);
  }
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
