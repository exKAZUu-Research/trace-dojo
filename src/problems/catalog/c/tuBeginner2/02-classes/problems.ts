import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cMakeClass1: {
    title: '構造体を作ろう(1)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

void move_forward(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker w = {new_turtle(<0-7>, <0-3>), <2-4>};
  move_forward(&w);
  w.speed = 1;
  move_forward(&w);
  return 0;
}`,
  },
  cMakeClass3: {
    title: '構造体を作ろう(2)',
    program: `typedef struct {
  Turtle *t;
  int size;
} Painter;

void draw_square(Painter *self) {
  for (int i = 0; i < self->size * 4; i++) {
    if (i % self->size == self->size - 1) {
      右を向く(self->t);
    } else {
      前に進む(self->t);
    }
  }
}

int main(void) {
  Painter p = {new_turtle(<0-4>, <0-4>), 2};
  draw_square(&p);
  p.size = <3-5>;
  draw_square(&p);
  return 0;
}`,
  },
  cMakeClass4: {
    title: '構造体を作ろう(3)',
    program: `typedef struct {
  Turtle *fast;
  Turtle *slow;
  int speed;
} Pair;

void move_forward(Pair *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->fast);
    前に進む(self->fast);
    前に進む(self->slow);
  }
}

void turn_right(Pair *self) {
  右を向く(self->fast);
  右を向く(self->slow);
}

int main(void) {
  Pair p = {new_turtle(<0-3>, <0-3>), new_turtle(<4-6>, 1), 2};
  move_forward(&p);
  p.speed = 1;
  turn_right(&p);
  move_forward(&p);
  return 0;
}`,
  },
  cMakeClass5: {
    title: '構造体を作ろう(4)',
    program: `typedef struct {
  Turtle *t;
  const char *operation;
} Robot;

void operate(Robot *self) {
  for (int i = 0; self->operation[i] != '\\0'; i++) {
    switch (self->operation[i]) {
    case 'F':
      前に進む(self->t);
      break;
    case 'R':
      右を向く(self->t);
      break;
    case 'L':
      左を向く(self->t);
      break;
    }
  }
}

int main(void) {
  Robot r = {new_turtle(<0-6>, <0-3>), "FFRF"};
  operate(&r);
  r.operation = "LFF";
  operate(&r);
  return 0;
}`,
  },
  cMakeClass6: {
    title: '構造体を作ろう(5)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

void move_forward(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
  self->speed++;
}

int main(void) {
  Walker w = {new_turtle(<0-6>, <0-2>), 1};
  右を向く(w.t);
  move_forward(&w);
  左を向く(w.t);
  move_forward(&w);
  move_forward(&w);
  return 0;
}`,
  },
  cStructCopy: {
    title: '構造体を作ろう(6)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

void move_forward(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker a = {new_turtle(<0-5>, <0-4>), 1};
  Walker b = a;
  b.speed = 2;
  move_forward(&a);
  右を向く(a.t);
  move_forward(&b);
  左を向く(b.t);
  move_forward(&a);
  return 0;
}`,
  },
  cConstructor1: {
    title: '初期化する関数を作ろう(1)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

Walker make_walker(int x, int y, int speed) {
  Walker w = {new_turtle(x, y), speed};
  return w;
}

void move_forward(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker w = make_walker(<0-7>, <0-3>, <2-4>);
  move_forward(&w);
  w.speed = 1;
  move_forward(&w);
  return 0;
}`,
  },
  cConstructor3: {
    title: '初期化する関数を作ろう(2)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

void init_walker(Walker *self, int x, int y, int speed) {
  self->t = new_turtle(x, y);
  self->speed = speed;
}

void move_forward(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
  self->speed--;
}

int main(void) {
  Walker w;
  init_walker(&w, <0-6>, <0-5>, 2);
  move_forward(&w);
  右を向く(w.t);
  move_forward(&w);
  move_forward(&w);
  左を向く(w.t);
  return 0;
}`,
  },
  cConstructor4: {
    title: '初期化する関数を作ろう(3)',
    program: `typedef struct {
  Turtle *t;
} Mover;

Mover make_mover(Turtle *t) {
  Mover m = {t};
  return m;
}

void draw_corner(Mover *self, int size) {
  for (int i = 0; i < size; i++) {
    前に進む(self->t);
  }
  右を向く(self->t);
  for (int i = 0; i < size; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Turtle *t1 = new_turtle(<0-3>, 4);
  Mover m = make_mover(t1);
  draw_corner(&m, 2);
  m.t = new_turtle(3, <0-3>);
  draw_corner(&m, 3);
  // どこからも指されなくなった亀は、消えることとする。
  m.t = t1;
  draw_corner(&m, 2);
  return 0;
}`,
  },
  cChallengeII2ConsumeMoves: {
    title: '残り回数を使うたびに減らす',
    program: `typedef struct {
  Turtle *t;
  int remaining;
} Budget;

Budget make_budget(int amount) {
  Budget b = {new_turtle(<0-6>, <0-6>), amount};
  return b;
}

void use(Budget *self) {
  if (self->remaining > 0) {
    前に進む(self->t);
    self->remaining--;
  }
}

int main(void) {
  Budget b = make_budget(2);
  use(&b);
  右を向く(b.t);
  use(&b);
  use(&b);
  左を向く(b.t);
  後に戻る(b.t);
  return 0;
}`,
    generation: generation.objects,
  },
  cChallengeII2OrientedStart: {
    title: '作る関数が決める向き',
    program: `typedef struct {
  Turtle *t;
} Compass;

Compass make_compass(int x, int y) {
  Compass c = {new_turtle(x, y)};
  右を向く(c.t);
  前に進む(c.t);
  return c;
}

void advance(Compass *self) {
  前に進む(self->t);
  左を向く(self->t);
}

int main(void) {
  Compass c = make_compass(<0-5>, <0-6>);
  advance(&c);
  左を向く(c.t);
  advance(&c);
  後に戻る(c.t);
  advance(&c);
  return 0;
}`,
    generation: generation.objects,
  },
  cChallengeII2IndependentCounters: {
    title: 'それぞれが持つ呼び出し回数',
    program: `typedef struct {
  Turtle *t;
  int count;
} Counter;

Counter make_counter(int x) {
  Counter c = {new_turtle(x, <0-6>), 0};
  return c;
}

void tick(Counter *self) {
  self->count++;
  if (self->count == 2) {
    右を向く(self->t);
  }
  前に進む(self->t);
}

int main(void) {
  Counter a = make_counter(<0-3>);
  Counter b = make_counter(6);
  tick(&a);
  tick(&b);
  tick(&a);
  tick(&a);
  右を向く(b.t);
  return 0;
}`,
    generation: generation.objects,
  },
  cChallengeII2FieldParameter: {
    title: '引数とメンバに同じ名前',
    program: `typedef struct {
  Turtle *t;
  int size;
} Memory;

void store(Memory *self, int size) {
  size += self->size;
  self->size = size - 1;
  if (size > 1) {
    前に進む(self->t);
  }
}

int main(void) {
  Memory m = {new_turtle(<0-6>, <0-5>), 1};
  store(&m, 2);
  右を向く(m.t);
  store(&m, 0);
  左を向く(m.t);
  store(&m, 1);
  後に戻る(m.t);
  return 0;
}`,
    generation: generation.objects,
  },
  cChallengeII2StoredPartner: {
    title: '渡された亀をメンバに保存',
    program: `typedef struct {
  Turtle *partner;
} Partner;

Partner make_partner(Turtle *source) {
  Partner p = {source};
  return p;
}

void corner(Partner *self) {
  右を向く(self->partner);
  前に進む(self->partner);
  左を向く(self->partner);
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-6>);
  Partner p = make_partner(t);
  前に進む(t);
  corner(&p);
  後に戻る(t);
  corner(&p);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.objects,
  },
  cChallengeII2DelayedRequest: {
    title: '前の要求を次の呼び出しで使う',
    program: `typedef struct {
  Turtle *t;
  int previous;
} Delayed;

void request(Delayed *self, int next) {
  if (self->previous > 0) {
    前に進む(self->t);
  }
  self->previous = next;
}

int main(void) {
  Delayed d = {new_turtle(<0-5>, <1-7>), 0};
  request(&d, 1);
  右を向く(d.t);
  request(&d, 0);
  右を向く(d.t);
  request(&d, 2);
  request(&d, 0);
  左を向く(d.t);
  前に進む(d.t);
  return 0;
}`,
    generation: generation.objects,
  },
  cChallengeII2PairedFields: {
    title: '外から変えるメンバで動きが変わる',
    program: `#include <stdbool.h>

typedef struct {
  Turtle *t;
  bool turn;
} Signal;

void act(Signal *self) {
  if (self->turn) {
    右を向く(self->t);
  }
  前に進む(self->t);
}

int main(void) {
  Signal s = {new_turtle(<0-5>, <0-6>), false};
  act(&s);
  s.turn = true;
  act(&s);
  s.turn = false;
  act(&s);
  後に戻る(s.t);
  return 0;
}`,
    generation: generation.objects,
  },
  cChallengeII2ComposedAction: {
    title: '二つの関数が同じメンバを使う',
    program: `typedef struct {
  Turtle *t;
  int count;
} PairAction;

void mark(PairAction *self) {
  self->count++;
  前に進む(self->t);
}

void choose(PairAction *self) {
  if (self->count == 1) {
    右を向く(self->t);
  } else {
    左を向く(self->t);
  }
  前に進む(self->t);
}

void run(PairAction *self) {
  mark(self);
  choose(self);
}

int main(void) {
  PairAction p = {new_turtle(<0-5>, <0-5>), 0};
  run(&p);
  run(&p);
  後に戻る(p.t);
  左を向く(p.t);
  return 0;
}`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
