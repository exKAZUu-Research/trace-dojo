import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cPackage1: {
    title: '標準ライブラリを使おう(1)',
    program: `#include <stdlib.h>

int main(void) {
  int from = <0-4>;
  int to = 5;
  Turtle *t = new_turtle(from, <0-7>);
  右を向く(t);
  // abs は絶対値を返す。
  int distance = abs(from - to);
  for (int i = 0; i < distance; i++) {
    前に進む(t);
  }
  return 0;
}`,
  },
  cPackage2: {
    title: '標準ライブラリを使おう(2)',
    program: `#include <string.h>

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-4>);
  char route[10] = "fr";
  // strcat は、文字列の後ろに別の文字列をつなげる。
  strcat(route, "fl");
  strcat(route, "ff");
  int length = (int)strlen(route);
  for (int i = 0; i < length; i++) {
    if (route[i] == 'f') {
      前に進む(t);
    } else if (route[i] == 'r') {
      右を向く(t);
    } else {
      左を向く(t);
    }
  }
  return 0;
}`,
  },
  cPackage3: {
    title: '標準ライブラリを使おう(3)',
    program: `#include <ctype.h>

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  char route[] = "3r2";
  for (int i = 0; route[i] != '\\0'; i++) {
    // isdigit は、数字の文字かどうかを調べる。
    if (isdigit(route[i])) {
      int n = route[i] - '0';
      for (int j = 0; j < n; j++) {
        前に進む(t);
      }
    } else {
      右を向く(t);
    }
  }
  return 0;
}`,
  },
  cPassByAddress: {
    title: '引数の渡し方を選ぼう(1)',
    program: `void walk_by_value(Turtle *t, int n) {
  while (n > 0) {
    前に進む(t);
    n--;
  }
}

void walk_by_address(Turtle *t, int *n) {
  while (*n > 0) {
    前に進む(t);
    (*n)--;
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-4>);
  int n = <1-4>;
  walk_by_value(t, n);
  右を向く(t);
  walk_by_address(t, &n);
  左を向く(t);
  walk_by_value(t, n);
  return 0;
}`,
  },
  cPassTwoResults: {
    title: '引数の渡し方を選ぼう(2)',
    program: `void divide(int a, int b, int *quotient, int *remainder) {
  *quotient = a / b;
  *remainder = a % b;
}

int main(void) {
  int x = 0;
  int y = 0;
  divide(<7-12>, 3, &x, &y);
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  return 0;
}`,
  },
  cPassArray: {
    title: '引数の渡し方を選ぼう(3)',
    program: `void walk_all(Turtle *t, const int steps[], int count) {
  for (int i = 0; i < count; i++) {
    for (int j = 0; j < steps[i]; j++) {
      前に進む(t);
    }
    右を向く(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-4>);
  int steps[] = {2, 1, 3};
  walk_all(t, steps, 2);
  walk_all(t, steps, 3);
  return 0;
}`,
  },
  cPassStruct: {
    title: '引数の渡し方を選ぼう(4)',
    program: `typedef struct {
  Turtle *t;
  int speed;
} Walker;

void boost_copy(Walker w) {
  w.speed++;
  for (int i = 0; i < w.speed; i++) {
    前に進む(w.t);
  }
}

void boost(Walker *self) {
  self->speed++;
  for (int i = 0; i < self->speed; i++) {
    前に進む(self->t);
  }
}

int main(void) {
  Walker w = {new_turtle(<0-5>, <1-5>), 1};
  boost_copy(w);
  右を向く(w.t);
  boost(&w);
  右を向く(w.t);
  boost_copy(w);
  return 0;
}`,
  },
  cPassFunction1: {
    title: '関数を引数で渡そう(1)',
    program: `void repeat(Turtle *t, int n, void (*action)(Turtle *)) {
  for (int i = 0; i < n; i++) {
    action(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<2-7>, <0-4>);
  repeat(t, 3, 前に進む);
  右を向く(t);
  repeat(t, 2, 後に戻る);
  return 0;
}`,
  },
  cPassFunction2: {
    title: '関数を引数で渡そう(2)',
    program: `#include <stdbool.h>

bool is_even(int n) {
  return n % 2 == 0;
}

bool is_last(int n) {
  return n == 2;
}

void walk(Turtle *t, bool (*rule)(int)) {
  for (int i = 0; i < 3; i++) {
    if (rule(i)) {
      右を向く(t);
    }
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <3-7>);
  walk(t, is_even);
  walk(t, is_last);
  return 0;
}`,
  },
  cChallengeII6ValueAndAddress: {
    title: '値とアドレスのどちらを渡すか',
    program: `int add_two(int n) {
  n += 2;
  return n;
}

void increase(int *n) {
  *n += 1;
}

int main(void) {
  int x = <0-4>;
  int y = add_two(x);
  increase(&x);
  Turtle *t = new_turtle(x, y);
  右を向く(t);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII6SwapByAddress: {
    title: 'アドレスを渡して交換する',
    program: `void swap(int *a, int *b) {
  int saved = *a;
  *a = *b;
  *b = saved;
}

int main(void) {
  int x = <0-3>;
  int y = <3-6>;
  swap(&x, &y);
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII6SortedPair: {
    title: '二つの結果を書き込む関数',
    program: `void sort_pair(int a, int b, int *low, int *high) {
  *low = a;
  *high = b;
  if (a > b) {
    *low = b;
    *high = a;
  }
}

int main(void) {
  int x = 0;
  int y = 0;
  sort_pair(<4-6>, <0-3>, &x, &y);
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII6SwitchTarget: {
    title: 'ポインタのアドレスを渡す',
    program: `void switch_to(Turtle **selected, Turtle *other) {
  右を向く(*selected);
  *selected = other;
  左を向く(*selected);
}

int main(void) {
  Turtle *a = new_turtle(<0-4>, <0-6>);
  Turtle *b = new_turtle(6, <0-7>);
  Turtle *selected = a;
  前に進む(selected);
  switch_to(&selected, b);
  前に進む(selected);
  前に進む(a);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII6PartialCount: {
    title: '配列と一緒に渡す要素数',
    program: `int sum(const int values[], int count) {
  int total = 0;
  for (int i = 0; i < count; i++) {
    total += values[i];
  }
  return total;
}

int main(void) {
  int values[] = {1, <0-3>, 2};
  int x = sum(values, 2);
  int y = sum(values, 3);
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII6ArrayModified: {
    title: '渡した配列を書き換える関数',
    program: `void double_all(int values[], int count) {
  for (int i = 0; i < count; i++) {
    values[i] *= 2;
  }
}

int main(void) {
  int values[] = {<1-3>, <0-3>};
  double_all(values, 2);
  Turtle *t = new_turtle(values[0], values[1]);
  右を向く(t);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII6CallbackOrder: {
    title: '渡す関数の順番',
    program: `void corner(Turtle *t) {
  前に進む(t);
  右を向く(t);
}

void apply(Turtle *t, void (*first)(Turtle *), void (*second)(Turtle *)) {
  first(t);
  second(t);
  first(t);
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-4>);
  apply(t, 前に進む, corner);
  apply(t, corner, 後に戻る);
  return 0;
}`,
    generation: generation.modifiers,
  },
  cChallengeII6ReturnedCopy: {
    title: '構造体を渡して新しい値を受け取る',
    program: `typedef struct {
  int x;
  int y;
} Point;

Point shift(Point p) {
  p.x += 2;
  p.y += 1;
  return p;
}

int main(void) {
  Point start = {<0-4>, <0-4>};
  Point goal = shift(start);
  Turtle *t = new_turtle(goal.x, start.y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
