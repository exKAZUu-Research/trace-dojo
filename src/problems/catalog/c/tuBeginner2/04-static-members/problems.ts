import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cStaticLocal1: {
    title: 'static変数を使おう(1)',
    program: `int next_steps(void) {
  static int steps = 0;
  steps++;
  return steps;
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <2-6>);
  for (int i = 0; i < 3; i++) {
    int n = next_steps();
    for (int j = 0; j < n; j++) {
      前に進む(t);
    }
    右を向く(t);
  }
  return 0;
}`,
  },
  cStaticLocal2: {
    title: 'static変数を使おう(2)',
    program: `void draw_line(Turtle *t) {
  static int calls = 0;
  int steps = 0;
  calls++;
  steps++;
  for (int i = 0; i < calls + steps; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-5>);
  draw_line(t);
  右を向く(t);
  draw_line(t);
  return 0;
}`,
  },
  cStaticLocal3: {
    title: 'static変数を使おう(3)',
    program: `#include <stdbool.h>

void turn(Turtle *t) {
  static bool right = true;
  if (right) {
    右を向く(t);
  } else {
    左を向く(t);
  }
  right = !right;
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  for (int i = 0; i < <3-6>; i++) {
    前に進む(t);
    turn(t);
  }
  return 0;
}`,
  },
  cStaticLocal4: {
    title: 'static変数を使おう(4)',
    program: `void draw_line(Turtle *t) {
  static int steps = 0;
  steps++;
  for (int i = 0; i < steps; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t1 = new_turtle(<0-3>, <0-3>);
  Turtle *t2 = new_turtle(<3-7>, <0-5>);
  draw_line(t1);
  draw_line(t2);
  draw_line(t1);
  return 0;
}`,
  },
  cStaticField1: {
    title: 'グローバル変数を使おう(1)',
    program: `int step_count = 0;

void move_two_steps(Turtle *t) {
  前に進む(t);
  step_count++;
  前に進む(t);
  step_count++;
}

int main(void) {
  Turtle *t1 = new_turtle(<0-4>, <0-5>);
  move_two_steps(t1);
  Turtle *t2 = new_turtle(<5-7>, 3);
  move_two_steps(t2);
  Turtle *t3 = new_turtle(step_count, 0);
  前に進む(t3);
  return 0;
}`,
  },
  cStaticField2: {
    title: 'グローバル変数を使おう(2)',
    program: `int speed = <2-5>;

void move_forward(Turtle *t) {
  for (int i = 0; i < speed; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t1 = new_turtle(<0-3>, 0);
  move_forward(t1);
  speed = 2;
  Turtle *t2 = new_turtle(<3-7>, 0);
  move_forward(t1);
  move_forward(t2);
  return 0;
}`,
  },
  cStaticField4: {
    title: 'グローバル変数を使おう(3)',
    program: `int speed = <1-3>;

void draw_line(Turtle *t) {
  for (int i = 0; i < speed; i++) {
    前に進む(t);
  }
  speed++;
}

void draw_square(Turtle *t) {
  for (int i = 0; i < 4; i++) {
    for (int j = 0; j < speed; j++) {
      前に進む(t);
    }
    右を向く(t);
  }
}

int main(void) {
  Turtle *t1 = new_turtle(<0-3>, 0);
  Turtle *t2 = new_turtle(3, <0-4>);
  draw_line(t1);
  draw_square(t2);
  speed = 2;
  draw_line(t1);
  return 0;
}`,
  },
  cStaticField6: {
    title: 'グローバル変数を使おう(4)',
    program: `int extra = 0;

typedef struct {
  Turtle *t;
  int base;
} Walker;

void move_forward(Walker *self) {
  for (int i = 0; i < self->base + extra; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker a = {new_turtle(<0-3>, <0-3>), 1};
  Walker b = {new_turtle(<3-7>, <0-3>), 1};
  move_forward(&a);
  move_forward(&b);
  a.base++;
  extra++;
  move_forward(&a);
  move_forward(&b);
  return 0;
}`,
  },
  cChallengeII4ConstructionTotal: {
    title: '作った後で全体の個数を読む',
    program: `int total = 0;

Turtle *create(int x) {
  total++;
  return new_turtle(x, <0-5>);
}

void mark(Turtle *t) {
  if (total == 2) {
    右を向く(t);
  }
  前に進む(t);
}

int main(void) {
  Turtle *a = create(<0-4>);
  mark(a);
  Turtle *b = create(5);
  mark(a);
  mark(b);
  左を向く(b);
  前に進む(b);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII4CommonBudget: {
    title: '二匹の亀で残りを分ける',
    program: `int left = 3;

Turtle *create(int x) {
  Turtle *t = new_turtle(x, <0-6>);
  右を向く(t);
  return t;
}

void use(Turtle *t) {
  if (left > 0) {
    前に進む(t);
    left--;
  }
  左を向く(t);
}

int main(void) {
  Turtle *a = create(<0-4>);
  Turtle *b = create(5);
  use(a);
  use(b);
  use(a);
  use(b);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII4DefaultSnapshot: {
    title: '既定の値を写した時点',
    program: `int default_mode = 1;

typedef struct {
  Turtle *t;
  int mode;
} Walker;

Walker make_walker(int x) {
  Walker w = {new_turtle(x, <1-7>), default_mode};
  return w;
}

void move(Walker *self) {
  if (self->mode == 1) {
    右を向く(self->t);
  } else {
    左を向く(self->t);
  }
  前に進む(self->t);
}

int main(void) {
  Walker a = make_walker(<0-4>);
  default_mode = 2;
  Walker b = make_walker(6);
  move(&a);
  move(&b);
  move(&a);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII4ResetShared: {
    title: '共有の回数をリセットする',
    program: `int count = 0;

Turtle *create(int x) {
  Turtle *t = new_turtle(x, <0-6>);
  右を向く(t);
  return t;
}

void reset(void) {
  count = 0;
}

void act(Turtle *t) {
  count++;
  if (count == 1) {
    左を向く(t);
  }
  前に進む(t);
}

int main(void) {
  Turtle *a = create(<0-4>);
  Turtle *b = create(5);
  act(a);
  act(b);
  reset();
  act(b);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII4SharedMode: {
    title: '一方が変えたモードをもう一方で使う',
    program: `#include <stdbool.h>

bool right = true;

void flip(void) {
  right = !right;
}

void move(Turtle *t) {
  if (right) {
    右を向く(t);
  } else {
    左を向く(t);
  }
  前に進む(t);
}

int main(void) {
  Turtle *a = new_turtle(<0-4>, <1-7>);
  Turtle *b = new_turtle(6, <0-7>);
  move(a);
  flip();
  move(b);
  flip();
  move(a);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII4LocalAndGlobal: {
    title: '個別の回数と全体の回数',
    program: `int total = 0;

typedef struct {
  Turtle *t;
  int own;
} Walker;

void act(Walker *self) {
  self->own++;
  total++;
  if (self->own == total) {
    右を向く(self->t);
  }
  前に進む(self->t);
}

int main(void) {
  Walker a = {new_turtle(<0-4>, <0-7>), 0};
  Walker b = {new_turtle(6, <0-6>), 0};
  act(&a);
  act(&b);
  act(&a);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII4OffsetReturn: {
    title: 'グローバル変数を使って計算する関数',
    program: `int shift = 1;

int position(int origin) {
  return origin + shift;
}

int main(void) {
  int first = position(<0-3>);
  Turtle *a = new_turtle(first, 2);
  shift = 3;
  int second = position(<1-3>);
  Turtle *b = new_turtle(second, 2);
  前に進む(a);
  右を向く(b);
  前に進む(b);
  左を向く(a);
  前に進む(a);
  左を向く(b);
  前に進む(b);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII4IssuedNumber: {
    title: '作った順の番号を構造体へ保存',
    program: `typedef struct {
  Turtle *t;
  int number;
} Walker;

int issue(void) {
  static int next = 0;
  next++;
  return next;
}

void mark(Walker *self) {
  if (self->number == 1) {
    右を向く(self->t);
  } else {
    左を向く(self->t);
  }
  前に進む(self->t);
}

int main(void) {
  Walker a = {new_turtle(<0-4>, <1-7>), issue()};
  Walker b = {new_turtle(6, <0-7>), issue()};
  mark(&a);
  mark(&b);
  mark(&a);
  return 0;
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
