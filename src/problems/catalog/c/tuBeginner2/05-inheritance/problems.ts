import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cInheritance1: {
    title: '構造体を入れ子にしよう(1)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

typedef struct {
  Walker base;
  int turns;
} Curve;

void draw_line(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

void draw_curve(Curve *self) {
  draw_line(&self->base);
  for (int i = 0; i < self->turns; i++) {
    右を向く(self->base.t);
  }
  draw_line(&self->base);
}

int main(void) {
  Curve c = {{new_turtle(<0-5>, <0-5>), <1-3>}, 1};
  draw_curve(&c);
  return 0;
}`,
  },
  cInheritance3: {
    title: '構造体を入れ子にしよう(2)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

typedef struct {
  Walker base;
  int extra;
} Curve;

void init_walker(Walker *self, int x, int y) {
  self->t = new_turtle(x, y);
  self->speed = 2;
}

void init_curve(Curve *self, int p) {
  init_walker(&self->base, p + 1, p);
  self->extra = 1;
}

void draw_line(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

void draw_curve(Curve *self) {
  draw_line(&self->base);
  右を向く(self->base.t);
  self->base.speed += self->extra;
  draw_line(&self->base);
}

int main(void) {
  Curve c;
  init_curve(&c, <0-3>);
  draw_curve(&c);
  return 0;
}`,
  },
  cInheritance4: {
    title: '構造体を入れ子にしよう(3)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

typedef struct {
  Walker base;
} Curve;

typedef struct {
  Curve base;
} Square;

void draw_line(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

void draw_curve(Curve *self) {
  draw_line(&self->base);
  右を向く(self->base.t);
  draw_line(&self->base);
}

void draw_square(Square *self) {
  draw_curve(&self->base);
  右を向く(self->base.base.t);
  draw_curve(&self->base);
}

int main(void) {
  Square s = {{{new_turtle(<0-5>, <0-5>), <1-3>}}};
  draw_square(&s);
  return 0;
}`,
  },
  cOverride1: {
    title: '関数ポインタを使おう(1)',
    program: `typedef struct {
  Turtle *t;
  int (*length)(void);
} Walker;

int normal_length(void) {
  return 2;
}

int fast_length(void) {
  return 3;
}

void draw_line(Walker *self) {
  int n = self->length();
  for (int i = 0; i < n; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker w = {new_turtle(<0-4>, <0-5>), normal_length};
  draw_line(&w);
  右を向く(w.t);
  w.length = fast_length;
  draw_line(&w);
  return 0;
}`,
  },
  cOverride2: {
    title: '関数ポインタを使おう(2)',
    program: `typedef struct {
  Turtle *t;
  int (*length)(void);
} Walker;

int normal_length(void) {
  return 2;
}

int fast_length(void) {
  return normal_length() + 1;
}

int super_fast_length(void) {
  return fast_length() + 1;
}

void draw_line(Walker *self) {
  int n = self->length();
  for (int i = 0; i < n; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker w = {new_turtle(<0-7>, <0-3>), super_fast_length};
  draw_line(&w);
  return 0;
}`,
  },
  cOverride3: {
    title: '関数ポインタを使おう(3)',
    program: `typedef struct Walker Walker;

struct Walker {
  Turtle *t;
  void (*draw)(Walker *self);
};

void draw_line(Walker *self) {
  for (int i = 0; i < 2; i++) {
    前に進む(self->t);
  }
}

void draw_curve(Walker *self) {
  draw_line(self);
  右を向く(self->t);
  draw_line(self);
}

int main(void) {
  Walker w = {new_turtle(<0-5>, <0-3>), draw_line};
  w.draw(&w);
  w.draw = draw_curve;
  w.draw(&w);
  return 0;
}`,
  },
  cPolymorphism1: {
    title: '配列で呼び分けよう(1)',
    program: `typedef struct {
  Turtle *t;
  int (*length)(void);
} Walker;

int normal_length(void) {
  return 2;
}

int fast_length(void) {
  return 3;
}

void draw_line(Walker *self) {
  int n = self->length();
  for (int i = 0; i < n; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker walkers[] = {
      {new_turtle(<0-3>, <0-5>), normal_length},
      {new_turtle(<3-7>, <0-4>), fast_length},
  };
  for (int i = 0; i < 2; i++) {
    draw_line(&walkers[i]);
  }
  return 0;
}`,
  },
  cPolymorphism2: {
    title: '配列で呼び分けよう(2)',
    program: `typedef struct Walker Walker;

struct Walker {
  Turtle *t;
  void (*draw)(Walker *self);
};

void draw_line(Walker *self) {
  for (int i = 0; i < 2; i++) {
    前に進む(self->t);
  }
}

void draw_curve(Walker *self) {
  draw_line(self);
  右を向く(self->t);
  draw_line(self);
}

int main(void) {
  Walker walkers[] = {
      {new_turtle(<0-3>, <0-5>), draw_line},
      {new_turtle(<3-5>, <0-3>), draw_curve},
  };
  for (int i = 0; i < 2; i++) {
    walkers[i].draw(&walkers[i]);
  }
  return 0;
}`,
  },
  cPolymorphism3: {
    title: '配列で呼び分けよう(3)',
    program: `typedef struct Walker Walker;

struct Walker {
  Turtle *t;
  void (*draw)(Walker *self);
};

typedef struct {
  Walker base;
  int speed;
} Runner;

void draw_step(Walker *self) {
  前に進む(self->t);
}

void draw_run(Walker *self) {
  // 先頭のメンバのアドレスは、外側の構造体のアドレスに戻せる。
  Runner *runner = (Runner *)self;
  for (int i = 0; i < runner->speed; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker w = {new_turtle(<0-2>, <0-6>), draw_step};
  Runner r = {{new_turtle(3, <0-4>), draw_run}, <2-4>};
  Walker *all[] = {&w, &r.base};
  for (int i = 0; i < 2; i++) {
    all[i]->draw(all[i]);
    右を向く(all[i]->t);
    all[i]->draw(all[i]);
  }
  return 0;
}`,
  },
  cChallengeII5ProtectedCounter: {
    title: '内側の構造体の値を外側から変える',
    program: `typedef struct {
  Turtle *t;
  int count;
} Walker;

typedef struct {
  Walker base;
  int amount;
} Booster;

void act(Walker *self) {
  self->count++;
  if (self->count > 2) {
    右を向く(self->t);
  }
  前に進む(self->t);
}

void boost(Booster *self) {
  self->base.count += self->amount;
}

int main(void) {
  Booster b = {{new_turtle(<0-6>, <0-6>), 0}, 2};
  act(&b.base);
  boost(&b);
  act(&b.base);
  act(&b.base);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII5ReverseOrder: {
    title: '関数ポインタで変わる動作の順',
    program: `typedef struct Walker Walker;

struct Walker {
  Turtle *t;
  void (*act)(Walker *self);
};

void turn_first(Walker *self) {
  右を向く(self->t);
  前に進む(self->t);
}

void move_first(Walker *self) {
  前に進む(self->t);
  右を向く(self->t);
}

int main(void) {
  Walker a = {new_turtle(<0-4>, <1-7>), turn_first};
  Walker b = {new_turtle(5, <0-6>), move_first};
  a.act(&a);
  b.act(&b);
  a.act(&a);
  b.act(&b);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII5SuperSuffix: {
    title: '元の動作の後に付け足す',
    program: `typedef struct Walker Walker;

struct Walker {
  Turtle *t;
  void (*act)(Walker *self);
};

void stroke(Walker *self) {
  前に進む(self->t);
  右を向く(self->t);
  前に進む(self->t);
}

void stroke_and_return(Walker *self) {
  stroke(self);
  後に戻る(self->t);
}

int main(void) {
  Walker w = {new_turtle(<0-6>, <0-5>), stroke_and_return};
  w.act(&w);
  左を向く(w.t);
  w.act(&w);
  前に進む(w.t);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII5TemplateDispatch: {
    title: '組み合わせ動作から差し替えた関数を呼ぶ',
    program: `typedef struct Walker Walker;

struct Walker {
  Turtle *t;
  int count;
  void (*unit)(Walker *self);
};

void plain_unit(Walker *self) {
  前に進む(self->t);
}

void alternating_unit(Walker *self) {
  self->count++;
  if (self->count % 2 == 0) {
    右を向く(self->t);
  }
  前に進む(self->t);
}

void pair(Walker *self) {
  self->unit(self);
  self->unit(self);
}

int main(void) {
  Walker w = {new_turtle(<0-5>, <0-4>), 0, plain_unit};
  pair(&w);
  w.unit = alternating_unit;
  pair(&w);
  pair(&w);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII5ReboundBase: {
    title: '同じポインタから異なる関数を呼ぶ',
    program: `typedef struct Walker Walker;

struct Walker {
  Turtle *t;
  void (*act)(Walker *self);
};

void act_left(Walker *self) {
  左を向く(self->t);
  前に進む(self->t);
}

void act_right(Walker *self) {
  前に進む(self->t);
  右を向く(self->t);
}

int main(void) {
  Walker a = {new_turtle(<1-5>, <1-7>), act_left};
  Walker b = {new_turtle(5, <0-6>), act_right};
  Walker *selected = &a;
  selected->act(selected);
  selected = &b;
  selected->act(selected);
  selected = &a;
  selected->act(selected);
  b.act(&b);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII5SwapFunctions: {
    title: '関数ポインタの中身を入れ替える',
    program: `void corner(Turtle *t) {
  前に進む(t);
  右を向く(t);
}

void step(Turtle *t) {
  前に進む(t);
  前に進む(t);
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  void (*first)(Turtle *) = corner;
  void (*second)(Turtle *) = step;
  void (*saved)(Turtle *) = first;
  first = second;
  second = saved;
  first(t);
  second(t);
  first(t);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII5ArrayDispatch: {
    title: '番号で選ぶ関数',
    program: `void corner(Turtle *t) {
  前に進む(t);
  右を向く(t);
}

void step(Turtle *t) {
  前に進む(t);
  前に進む(t);
}

int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-6>);
  void (*actions[])(Turtle *) = {corner, step};
  int order[] = {0, 1, 0};
  for (int i = 0; i < 3; i++) {
    actions[order[i]](t);
  }
  return 0;
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
