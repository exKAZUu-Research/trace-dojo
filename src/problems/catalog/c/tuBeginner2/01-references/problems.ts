import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cMultiObject1: {
    title: 'ポインタを使おう(1)',
    program: `int main(void) {
  Turtle *t1 = new_turtle(<0-3>, <0-3>);
  Turtle *t2 = new_turtle(<4-7>, 3);
  前に進む(t1);
  右を向く(t1);
  前に進む(t2);
  左を向く(t2);
  return 0;
}`,
  },
  cPointerAlias: {
    title: 'ポインタを使おう(2)',
    program: `int main(void) {
  Turtle *t1 = new_turtle(<0-6>, <0-5>);
  Turtle *t2 = t1;
  前に進む(t1);
  右を向く(t2);
  前に進む(t1);
  左を向く(t1);
  前に進む(t2);
  return 0;
}`,
  },
  cPointerToInt: {
    title: 'ポインタを使おう(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-7>, 0);
  int steps = <1-4>;
  int *p = &steps;
  *p = *p + 2;
  for (int i = 0; i < steps; i++) {
    前に進む(t);
  }
  return 0;
}`,
  },
  cMultiObject4: {
    title: 'ポインタを使おう(4)',
    program: `int main(void) {
  Turtle *t1 = new_turtle(<0-2>, 6);
  Turtle *t2 = new_turtle(6, 0);
  右を向く(t1);
  右を向く(t1);
  for (int i = 0; i < <4-6>; i++) {
    前に進む(t1);
    前に進む(t2);
    if (i % 2 == 0) {
      左を向く(t1);
      左を向く(t2);
    } else {
      右を向く(t1);
      右を向く(t2);
    }
  }
  return 0;
}`,
  },
  cMultiObject5: {
    title: 'ポインタを使おう(5)',
    program: `int main(void) {
  Turtle *t = new_turtle(0, 3);
  Turtle *walls[] = {new_turtle(<3-6>, 3), new_turtle(0, 0), new_turtle(1, 6),
                     new_turtle(6, 4)};
  右を向く(t);
  while (前に進めるか(t)) {
    while (前に進めるか(t)) {
      前に進む(t);
    }
    右を向く(t);
  }
  後に戻る(walls[0]);
  return 0;
}`,
  },
  cMultiObject6: {
    title: 'ポインタを使おう(6)',
    program: `void N歩前に進める(Turtle *t, int n) { // atomic
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *turtles[3];
  for (int i = 0; i < 3; i++) {
    turtles[i] = new_turtle(<0-3> + i * 2, 0);
  }
  for (int i = 0; i < 3; i++) {
    for (int j = 0; j < 3; j++) {
      N歩前に進める(turtles[j], j);
    }
  }
  return 0;
}`,
  },
  cGarbageCollection1: {
    title: 'ポインタの付け替え(1)',
    program: `int main(void) {
  Turtle *t1 = new_turtle(<0-3>, <0-5>);
  前に進む(t1);
  右を向く(t1);
  Turtle *t2 = new_turtle(<4-7>, 3);
  前に進む(t2);
  // どこからも指されなくなった亀は、消えることとする。
  t2 = t1;
  前に進む(t2);
  return 0;
}`,
  },
  cGarbageCollection2: {
    title: 'ポインタの付け替え(2)',
    program: `int main(void) {
  Turtle *t1 = new_turtle(<0-3>, 1);
  Turtle *t2 = new_turtle(4, <2-5>);
  Turtle *t3 = new_turtle(6, 3);
  前に進む(t1);
  前に進む(t2);
  前に進む(t3);
  // どこからも指されなくなった亀は、消えることとする。
  t2 = t1;
  t3 = t2;
  前に進む(t3);
  前に進む(t2);
  前に進む(t1);
  return 0;
}`,
  },
  cFreeTurtle: {
    title: 'ポインタの付け替え(3)',
    program: `#include <stdlib.h>

int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-5>);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  // free に渡した亀は、消えることとする。
  free(t);
  t = new_turtle(<4-7>, 2);
  前に進む(t);
  return 0;
}`,
  },
  cGarbageCollection4: {
    title: 'ポインタの付け替え(4)',
    program: `#include <stddef.h>

int main(void) {
  Turtle *turtles[4];
  for (int i = 0; i < 4; i++) {
    turtles[i] = new_turtle(<0-4> + i, <0-3>);
  }
  for (int i = 0; i < 3; i++) {
    // NULL は、何も指していないことを表す。
    // どこからも指されなくなった亀は、消えることとする。
    turtles[i] = NULL;
    for (int j = 0; j < 4; j++) {
      if (turtles[j] != NULL) {
        前に進む(turtles[j]);
      }
    }
  }
  return 0;
}`,
  },
  cGarbageCollection5: {
    title: 'ポインタの付け替え(5)',
    program: `void 線を描く(int x, int y, int turns, int steps) {
  Turtle *t = new_turtle(x, y);
  for (int i = 0; i < turns; i++) {
    右を向く(t);
  }
  for (int i = 0; i < steps; i++) {
    前に進む(t);
  }
  // 関数が終わると変数 t がなくなり、亀も消えることとする。
}

int main(void) {
  線を描く(1, 1, 1, <2-5>);
  線を描く(<1-4>, 5, 2, 3);
  Turtle *t = new_turtle(5, 4);
  前に進む(t);
  return 0;
}`,
  },
  cChallengeII1SharedHeading: {
    title: '同じ亀を指す二つのポインタ',
    program: `int main(void) {
  Turtle *first = new_turtle(<0-3>, <0-5>);
  Turtle *alias = first;
  Turtle *other = new_turtle(5, <1-4>);
  前に進む(first);
  右を向く(alias);
  前に進む(first);
  左を向く(other);
  前に進む(other);
  後に戻る(alias);
  左を向く(first);
  前に進む(alias);
  後に戻る(other);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeII1SwapHandles: {
    title: '指す亀を交換した後',
    program: `int main(void) {
  Turtle *left = new_turtle(<1-4>, <0-6>);
  Turtle *right = new_turtle(6, <0-6>);
  右を向く(left);
  左を向く(right);
  Turtle *saved = left;
  left = right;
  right = saved;
  前に進む(left);
  後に戻る(right);
  右を向く(left);
  左を向く(right);
  前に進む(left);
  前に進む(right);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeII1ReplaceSlot: {
    title: '入れ替えた要素と残ったポインタ',
    program: `int main(void) {
  Turtle *old = new_turtle(<0-3>, <0-6>);
  Turtle *replacement = new_turtle(6, <0-6>);
  Turtle *slots[] = {old, replacement};
  Turtle *held = slots[0];
  slots[0] = replacement;
  前に進む(held);
  左を向く(slots[0]);
  前に進む(slots[0]);
  右を向く(held);
  前に進む(old);
  右を向く(replacement);
  前に進む(slots[1]);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeII1DetachAlias: {
    title: 'ポインタが次に指す亀',
    program: `int main(void) {
  Turtle *first = new_turtle(<1-4>, <0-6>);
  Turtle *second = new_turtle(6, <0-6>);
  Turtle *active = first;
  前に進む(active);
  右を向く(active);
  active = second;
  左を向く(active);
  前に進む(active);
  後に戻る(first);
  右を向く(second);
  前に進む(active);
  左を向く(first);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeII1RepeatedEntry: {
    title: '同じ亀が二つの要素にある',
    program: `int main(void) {
  Turtle *shared = new_turtle(<0-4>, <1-7>);
  Turtle *separate = new_turtle(6, <0-6>);
  Turtle *turns[] = {shared, shared, separate};
  右を向く(turns[0]);
  右を向く(turns[1]);
  前に進む(shared);
  左を向く(turns[2]);
  前に進む(separate);
  左を向く(turns[0]);
  前に進む(shared);
  右を向く(separate);
  前に進む(separate);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeII1KeepOriginal: {
    title: '元の亀を指したまま新しい亀へ',
    program: `int main(void) {
  Turtle *current = new_turtle(<0-4>, <0-5>);
  Turtle *original = current;
  前に進む(current);
  current = new_turtle(6, <0-6>);
  左を向く(current);
  前に進む(current);
  右を向く(original);
  前に進む(original);
  右を向く(current);
  前に進む(current);
  左を向く(original);
  前に進む(original);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeII1ParameterRebind: {
    title: '引数の付け替えは呼び出し元へ戻らない',
    program: `void shift(Turtle *selected, Turtle *other) {
  右を向く(selected);
  selected = other;
  左を向く(selected);
  前に進む(selected);
}

int main(void) {
  Turtle *a = new_turtle(<0-4>, <1-7>);
  Turtle *b = new_turtle(6, <1-7>);
  shift(a, b);
  前に進む(a);
  後に戻る(b);
  右を向く(a);
  前に進む(a);
  左を向く(b);
  前に進む(b);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeII1PointerTarget: {
    title: '書き換える変数を切り替える',
    program: `int main(void) {
  int x = <0-3>;
  int y = <0-3>;
  int *p = &x;
  *p += 2;
  p = &y;
  *p += 1;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
