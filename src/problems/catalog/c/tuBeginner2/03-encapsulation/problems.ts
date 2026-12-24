import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cEncapsulation: {
    title: 'カプセル化(1)',
    program: `#include <stdlib.h>

// walker.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Walker Walker;
Walker *new_walker(int x, int y, int speed);
void move_forward(Walker *self);
void change_speed(Walker *self, int speed);

int main(void) {
  Walker *w = new_walker(<0-7>, <0-3>, <2-4>);
  move_forward(w);
  change_speed(w, 1);
  move_forward(w);
  return 0;
}

// walker.c の内容。構造体の中身は、ここでだけ使える。
struct Walker {
  Turtle *t;
  int speed;
};

Walker *new_walker(int x, int y, int speed) {
  Walker *self = malloc(sizeof(Walker));
  self->t = new_turtle(x, y);
  self->speed = speed;
  return self;
}

void move_forward(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

void change_speed(Walker *self, int speed) {
  self->speed = speed;
}`,
  },
  cEncapsulation2: {
    title: 'カプセル化(2)',
    program: `#include <stdlib.h>

// walker.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Walker Walker;
Walker *new_walker(int x, int y, int speed);
int get_speed(const Walker *self);
void move_forward(Walker *self);

int main(void) {
  Walker *w = new_walker(<0-3>, <0-5>, 1);
  move_forward(w);
  move_forward(w);
  // どこからも指されなくなった亀は、消えることとする。
  w = new_walker(<4-7>, 2, get_speed(w) * 2);
  move_forward(w);
  return 0;
}

// walker.c の内容。構造体の中身は、ここでだけ使える。
struct Walker {
  Turtle *t;
  int speed;
};

Walker *new_walker(int x, int y, int speed) {
  Walker *self = malloc(sizeof(Walker));
  self->t = new_turtle(x, y);
  self->speed = speed;
  return self;
}

int get_speed(const Walker *self) {
  return self->speed;
}

void move_forward(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}`,
  },
  cWithoutEncapsulation: {
    title: 'カプセル化なし(1)',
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
  Walker w = {new_turtle(<0-4>, <0-4>), <2-4>};
  move_forward(&w);
  w.speed = -1;
  move_forward(&w);
  右を向く(w.t);
  w.speed = 3;
  move_forward(&w);
  return 0;
}`,
  },
  cWithoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `typedef struct {
  Turtle *t;
  int left;
} Walker;

void step(Walker *self) {
  if (self->left > 0) {
    前に進む(self->t);
    self->left--;
  }
}

int main(void) {
  Walker w = {new_turtle(<0-5>, <0-5>), 3};
  step(&w);
  // step を使わないので、left は減らない。
  前に進む(w.t);
  右を向く(w.t);
  for (int i = 0; i < 4; i++) {
    step(&w);
  }
  return 0;
}`,
  },
  cWithEncapsulation2: {
    title: 'カプセル化あり(1)',
    program: `#include <stdlib.h>

// curve.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Curve Curve;
Curve *new_curve(int x, int y, int size);
void draw(Curve *self);

int main(void) {
  Curve *c = new_curve(<0-3>, <0-3>, <1-4>);
  draw(c);
  return 0;
}

// curve.c の内容。構造体の中身は、ここでだけ使える。
struct Curve {
  Turtle *t;
  int size;
};

Curve *new_curve(int x, int y, int size) {
  Curve *self = malloc(sizeof(Curve));
  self->t = new_turtle(x, y);
  self->size = size;
  return self;
}

// static の付いた関数は、このファイルの外からは呼べない。
static void draw_line(Curve *self) {
  for (int i = 0; i < self->size; i++) {
    前に進む(self->t);
  }
}

void draw(Curve *self) {
  draw_line(self);
  右を向く(self->t);
  draw_line(self);
}`,
  },
  cWithEncapsulation4: {
    title: 'カプセル化あり(2)',
    program: `#include <stdlib.h>

// walker.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Walker Walker;
Walker *new_walker(int x, int y, int speed);
void move_forward(Walker *self);
void set_speed(Walker *self, int speed);

int main(void) {
  Walker *w = new_walker(<0-7>, <0-2>, 1);
  set_speed(w, 2);
  move_forward(w);
  set_speed(w, -1);
  move_forward(w);
  set_speed(w, 99);
  move_forward(w);
  return 0;
}

// walker.c の内容。構造体の中身は、ここでだけ使える。
struct Walker {
  Turtle *t;
  int speed;
};

Walker *new_walker(int x, int y, int speed) {
  Walker *self = malloc(sizeof(Walker));
  self->t = new_turtle(x, y);
  self->speed = speed;
  return self;
}

void move_forward(Walker *self) {
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

void set_speed(Walker *self, int speed) {
  if (speed < 0) {
    self->speed = 0;
  } else if (speed > 3) {
    self->speed = 3;
  } else {
    self->speed = speed;
  }
}`,
  },
  cWithEncapsulation5: {
    title: 'カプセル化あり(3)',
    program: `#include <stdlib.h>

// walker.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Walker Walker;
Walker *new_walker(int x, int y, int speed);
void move_forward(Walker *self);
void change_speed(Walker *self, int speed);

int main(void) {
  Walker *w = new_walker(<0-7>, 0, <2-4>);
  move_forward(w);
  change_speed(w, -2);
  move_forward(w);
  change_speed(w, 5);
  move_forward(w);
  return 0;
}

// walker.c の内容。構造体の中身は、ここでだけ使える。
struct Walker {
  Turtle *t;
  int speed;
};

Walker *new_walker(int x, int y, int speed) {
  Walker *self = malloc(sizeof(Walker));
  self->t = new_turtle(x, y);
  self->speed = speed;
  return self;
}

void move_forward(Walker *self) {
  // abs は絶対値を返す。
  for (int i = 0; i < abs(self->speed); i++) {
    前に進む(self->t);
  }
}

void change_speed(Walker *self, int speed) {
  if (self->speed * speed < 0) {
    右を向く(self->t);
    右を向く(self->t);
  }
  self->speed = speed;
}`,
  },
  cWithEncapsulation6: {
    title: 'カプセル化あり(4)',
    program: `#include <stdlib.h>

// walker.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Walker Walker;
Walker *new_walker(int x, int y);
void move_forward(Walker *self);
void teleport(Walker *self, int x, int y);

int main(void) {
  Walker *w = new_walker(3, 3);
  move_forward(w);
  move_forward(w);
  teleport(w, <0-7>, <0-5>);
  move_forward(w);
  return 0;
}

// walker.c の内容。構造体の中身は、ここでだけ使える。
struct Walker {
  Turtle *t;
};

Walker *new_walker(int x, int y) {
  Walker *self = malloc(sizeof(Walker));
  self->t = new_turtle(x, y);
  return self;
}

void move_forward(Walker *self) {
  前に進む(self->t);
}

void teleport(Walker *self, int x, int y) {
  // どこからも指されなくなった亀は、消えることとする。
  self->t = new_turtle(x, y);
}`,
  },
  cWithEncapsulation7: {
    title: 'カプセル化あり(5)',
    program: `#include <stdlib.h>

// robot.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Robot Robot;
Robot *new_robot(int x, int y);
void set_operation(Robot *self, const char *operation);
void operate(Robot *self);

int main(void) {
  Robot *r = new_robot(<0-6>, <0-4>);
  set_operation(r, "FFRFR");
  operate(r);
  set_operation(r, "ABC");
  operate(r);
  return 0;
}

// robot.c の内容。構造体の中身は、ここでだけ使える。
struct Robot {
  Turtle *t;
  const char *operation;
};

Robot *new_robot(int x, int y) {
  Robot *self = malloc(sizeof(Robot));
  self->t = new_turtle(x, y);
  self->operation = "F";
  return self;
}

void set_operation(Robot *self, const char *operation) {
  self->operation = operation;
}

void operate(Robot *self) {
  for (int i = 0; self->operation[i] != '\\0'; i++) {
    switch (self->operation[i]) {
    case 'F':
      前に進む(self->t);
      break;
    case 'B':
      後に戻る(self->t);
      break;
    case 'R':
      右を向く(self->t);
      break;
    }
  }
}`,
  },
  cChallengeII3RejectRequest: {
    title: '範囲外の設定を受け付けない',
    program: `#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
void set_amount(Vault *self, int value);
void use(Vault *self);

int main(void) {
  Vault *v = new_vault();
  set_amount(v, 2);
  use(v);
  set_amount(v, 4);
  use(v);
  set_amount(v, 0);
  use(v);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  int amount;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-6>, <0-6>);
  self->amount = 1;
  return self;
}

void set_amount(Vault *self, int value) {
  if (value >= 0 && value <= 2) {
    self->amount = value;
  }
}

void use(Vault *self) {
  if (self->amount == 2) {
    前に進む(self->t);
  }
  右を向く(self->t);
}`,
    generation: generation.modifiers,
  },
  cChallengeII3SpendRequest: {
    title: 'まとめて使える残り回数',
    program: `#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
void spend(Vault *self, int requested);

int main(void) {
  Vault *v = new_vault();
  spend(v, 2);
  spend(v, 2);
  spend(v, 1);
  spend(v, 1);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  int left;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-7>, <0-6>);
  self->left = 3;
  return self;
}

void spend(Vault *self, int requested) {
  if (requested <= self->left) {
    self->left -= requested;
    前に進む(self->t);
  }
  右を向く(self->t);
}`,
    generation: generation.modifiers,
  },
  cChallengeII3ToggleMode: {
    title: '関数で方向モードを切り替える',
    program: `#include <stdbool.h>
#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
void toggle(Vault *self);
void move(Vault *self);

int main(void) {
  Vault *v = new_vault();
  move(v);
  toggle(v);
  move(v);
  move(v);
  toggle(v);
  move(v);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  bool right;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-6>, <0-5>);
  self->right = true;
  return self;
}

void toggle(Vault *self) {
  self->right = !self->right;
}

void move(Vault *self) {
  if (self->right) {
    右を向く(self->t);
  } else {
    左を向く(self->t);
  }
  前に進む(self->t);
}`,
    generation: generation.modifiers,
  },
  cChallengeII3ResetCounter: {
    title: '位置を戻さず回数だけ戻す',
    program: `#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
void reset(Vault *self);
void pulse(Vault *self);

int main(void) {
  Vault *v = new_vault();
  pulse(v);
  pulse(v);
  reset(v);
  pulse(v);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  int count;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-5>, <1-7>);
  self->count = 0;
  return self;
}

void reset(Vault *self) {
  self->count = 0;
}

void pulse(Vault *self) {
  self->count++;
  if (self->count == 1) {
    右を向く(self->t);
  }
  前に進む(self->t);
}`,
    generation: generation.modifiers,
  },
  cChallengeII3SavedGetter: {
    title: '取得した数と現在の数',
    program: `#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
int get_count(const Vault *self);
void increase(Vault *self);
void choose(Vault *self, int saved);

int main(void) {
  Vault *v = new_vault();
  int saved = get_count(v);
  increase(v);
  choose(v, saved);
  int current = get_count(v);
  choose(v, current);
  increase(v);
  choose(v, saved);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  int count;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-5>, <0-4>);
  self->count = 1;
  return self;
}

int get_count(const Vault *self) {
  return self->count;
}

void increase(Vault *self) {
  self->count++;
  前に進む(self->t);
}

void choose(Vault *self, int saved) {
  if (saved < self->count) {
    右を向く(self->t);
  } else {
    左を向く(self->t);
  }
  前に進む(self->t);
}`,
    generation: generation.modifiers,
  },
  cChallengeII3TransferCredit: {
    title: '取り出した値を別の操作へ渡す',
    program: `#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
int withdraw(Vault *self);
void deposit(Vault *self, int value);
void mark(Vault *self);

int main(void) {
  Vault *v = new_vault();
  int taken = withdraw(v);
  mark(v);
  deposit(v, taken);
  mark(v);
  mark(v);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  int credit;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-6>, <1-7>);
  self->credit = 2;
  return self;
}

int withdraw(Vault *self) {
  int old = self->credit;
  self->credit = 0;
  return old;
}

void deposit(Vault *self, int value) {
  self->credit += value;
}

void mark(Vault *self) {
  if (self->credit > 1) {
    前に進む(self->t);
  }
  右を向く(self->t);
}`,
    generation: generation.modifiers,
  },
  cChallengeII3PairedUpdate: {
    title: '二つのメンバを一緒に更新',
    program: `#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
void resize(Vault *self, int width, int height);
void mark(Vault *self);

int main(void) {
  Vault *v = new_vault();
  resize(v, 2, 1);
  mark(v);
  resize(v, 1, 2);
  mark(v);
  mark(v);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  int width;
  int height;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-4>, <0-7>);
  self->width = 1;
  self->height = 1;
  return self;
}

void resize(Vault *self, int width, int height) {
  self->width = width;
  self->height = height;
}

void mark(Vault *self) {
  if (self->width > self->height) {
    右を向く(self->t);
  }
  前に進む(self->t);
}`,
    generation: generation.modifiers,
  },
  cChallengeII3ThresholdPulse: {
    title: '二回の要求で一度だけ進む',
    program: `#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
void request(Vault *self);

int main(void) {
  Vault *v = new_vault();
  request(v);
  request(v);
  request(v);
  request(v);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  int pending;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-6>, <0-6>);
  self->pending = 0;
  return self;
}

void request(Vault *self) {
  self->pending++;
  if (self->pending == 2) {
    前に進む(self->t);
    右を向く(self->t);
    self->pending = 0;
  }
}`,
    generation: generation.modifiers,
  },
  cChallengeII3ConsumeOldValue: {
    title: '古い値を返してから更新する',
    program: `#include <stdlib.h>

// vault.h の内容。main からは、型の名前と関数だけが見える。
typedef struct Vault Vault;
Vault *new_vault(void);
int take(Vault *self);
void mark(Vault *self, int value);

int main(void) {
  Vault *v = new_vault();
  int first = take(v);
  mark(v, first);
  int second = take(v);
  mark(v, second);
  mark(v, second + 1);
  return 0;
}

// vault.c の内容。構造体の中身は、ここでだけ使える。
struct Vault {
  Turtle *t;
  int next;
};

Vault *new_vault(void) {
  Vault *self = malloc(sizeof(Vault));
  self->t = new_turtle(<0-5>, <1-7>);
  self->next = 1;
  return self;
}

int take(Vault *self) {
  int old = self->next;
  self->next++;
  return old;
}

void mark(Vault *self, int value) {
  if (value == self->next) {
    左を向く(self->t);
  } else {
    右を向く(self->t);
  }
  前に進む(self->t);
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
