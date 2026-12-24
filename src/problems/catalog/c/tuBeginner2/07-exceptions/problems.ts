import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cException1: {
    title: '戻り値で失敗を伝えよう(1)',
    program: `#include <stdbool.h>

bool draw_line(Turtle *t) {
  for (int i = 0; i < 4; i++) {
    if (!前に進めるか(t)) {
      return false;
    }
    前に進む(t);
  }
  return true;
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-3>);
  bool ok = draw_line(t);
  if (ok) {
    ok = draw_line(t);
  }
  if (!ok) {
    右を向く(t);
    前に進む(t);
  }
  return 0;
}`,
  },
  cException2: {
    title: '戻り値で失敗を伝えよう(2)',
    program: `#include <stdbool.h>

bool draw_line(Turtle *t) {
  for (int i = 0; i < 4; i++) {
    if (!前に進めるか(t)) {
      return false;
    }
    前に進む(t);
  }
  return true;
}

int main(void) {
  Turtle *t = new_turtle(<0-3>, <3-6>);
  // 戻り値を確かめないと、失敗しても次の行へ進む。
  draw_line(t);
  右を向く(t);
  draw_line(t);
  return 0;
}`,
  },
  cException4: {
    title: '戻り値で失敗を伝えよう(3)',
    program: `#include <stdbool.h>

bool draw_line(Turtle *t) {
  for (int i = 0; i < 4; i++) {
    if (!前に進めるか(t)) {
      return false;
    }
    前に進む(t);
  }
  return true;
}

bool draw_two_lines(Turtle *t) {
  for (int i = 0; i < 2; i++) {
    if (!draw_line(t)) {
      右を向く(t);
      return false;
    }
  }
  return true;
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-3>);
  if (!draw_two_lines(t)) {
    前に進む(t);
  }
  return 0;
}`,
  },
  cNotFound: {
    title: '戻り値で失敗を伝えよう(4)',
    program: `int find(const int values[], int count, int target) {
  for (int i = 0; i < count; i++) {
    if (values[i] == target) {
      return i;
    }
  }
  // 見つからないことを、番号になり得ない値で伝える。
  return -1;
}

int main(void) {
  int values[] = {3, 5, 8};
  Turtle *t = new_turtle(<0-5>, <0-6>);
  int found = find(values, 3, 5);
  if (found >= 0) {
    前に進む(t);
  }
  found = find(values, 3, 4);
  if (found < 0) {
    右を向く(t);
  }
  前に進む(t);
  return 0;
}`,
  },
  cOriginalException3: {
    title: 'エラーコードを使おう(1)',
    program: `typedef enum { OK, OUT_OF_BOARD, COLORED } Status;

Status draw_square(Turtle *t) {
  for (int i = 0; i < 4; i++) {
    if (!前に進めるか(t)) {
      return OUT_OF_BOARD;
    }
    if (前のマスが塗られているか(t)) {
      return COLORED;
    }
    前に進む(t);
    右を向く(t);
  }
  return OK;
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-6>);
  Status status = draw_square(t);
  switch (status) {
  case OUT_OF_BOARD:
    右を向く(t);
    break;
  case COLORED:
    前に進む(t);
    左を向く(t);
    break;
  case OK:
    後に戻る(t);
    break;
  }
  return 0;
}`,
  },
  cOriginalException4: {
    title: 'エラーコードを使おう(2)',
    program: `typedef enum { OK, OUT_OF_BOARD } Status;

Status draw_line(Turtle *t) {
  for (int i = 0; i < 3; i++) {
    if (!前に進めるか(t)) {
      return OUT_OF_BOARD;
    }
    前に進む(t);
  }
  return OK;
}

Status draw_curve(Turtle *t) {
  Status status = draw_line(t);
  if (status != OK) {
    return status;
  }
  右を向く(t);
  return draw_line(t);
}

int main(void) {
  Turtle *t = new_turtle(<4-6>, <0-4>);
  Status status = draw_curve(t);
  if (status == OUT_OF_BOARD) {
    左を向く(t);
    後に戻る(t);
  }
  return 0;
}`,
  },
  cOriginalException5: {
    title: 'エラーコードを使おう(3)',
    program: `typedef enum { OK, OUT_OF_BOARD } Status;

Status draw_line(Turtle *t, int size) {
  for (int i = 0; i < size; i++) {
    if (!前に進めるか(t)) {
      return OUT_OF_BOARD;
    }
    前に進む(t);
  }
  return OK;
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <3-5>);
  for (int n = 2; n < 5; n++) {
    Status status = draw_line(t, n);
    if (status == OUT_OF_BOARD) {
      右を向く(t);
    }
  }
  return 0;
}`,
  },
  cChallengeII7ValidateBeforeMove: {
    title: '進む前に断る',
    program: `#include <stdbool.h>

bool advance(Turtle *t, int count) {
  if (count < 0) {
    return false;
  }
  for (int i = 0; i < count; i++) {
    前に進む(t);
  }
  return true;
}

int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-6>);
  if (advance(t, -1)) {
    左を向く(t);
  } else {
    右を向く(t);
    前に進む(t);
  }
  advance(t, 2);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII7PartialProgress: {
    title: '途中まで進んだ後の失敗',
    program: `#include <stdbool.h>

bool risky(Turtle *t, int count) {
  前に進む(t);
  if (count == 0) {
    return false;
  }
  左を向く(t);
  return true;
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  if (!risky(t, 0)) {
    右を向く(t);
    前に進む(t);
  }
  if (risky(t, 1)) {
    前に進む(t);
  }
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII7RethrowHeading: {
    title: '向きを変えてから呼び出し元へ伝える',
    program: `#include <stdbool.h>

bool inner(Turtle *t, int n) {
  前に進む(t);
  if (n == 1) {
    右を向く(t);
    return false;
  }
  return true;
}

bool outer(Turtle *t) {
  if (!inner(t, 1)) {
    前に進む(t);
    return false;
  }
  return true;
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-5>);
  if (!outer(t)) {
    左を向く(t);
    前に進む(t);
  }
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII7SecondRequestRejected: {
    title: '二度目の依頼で返るエラーコード',
    program: `typedef enum { OK, EMPTY } Status;

Status request(Turtle *t, int amount) {
  if (amount == 0) {
    return EMPTY;
  }
  for (int i = 0; i < amount; i++) {
    前に進む(t);
  }
  return OK;
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-4>);
  Status first = request(t, <1-3>);
  Status second = request(t, 0);
  if (first == OK) {
    右を向く(t);
  }
  if (second == EMPTY) {
    前に進む(t);
  }
  左を向く(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII7CatchEachIteration: {
    title: '失敗した回だけ別の動作をする',
    program: `#include <stdbool.h>

bool check(int n) {
  return n != 1;
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-6>);
  for (int i = 0; i < 4; i++) {
    if (!check(i)) {
      右を向く(t);
      continue;
    }
    前に進む(t);
  }
  左を向く(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII7CatchWholeLoop: {
    title: '失敗したら繰り返しをやめる',
    program: `#include <stdbool.h>

bool move_and_check(Turtle *t, int limit) {
  static int moved = 0;
  前に進む(t);
  moved++;
  return moved < limit;
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-3>);
  while (true) {
    if (!move_and_check(t, <2-4>)) {
      break;
    }
  }
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII7TranslatedError: {
    title: 'エラーコードを次の動作に変える',
    program: `typedef enum { MOVED, BLOCKED } Result;
typedef enum { KEEP, TURN } Action;

Result step(Turtle *t) {
  if (!前に進めるか(t)) {
    return BLOCKED;
  }
  前に進む(t);
  return MOVED;
}

Action decide(Result result) {
  if (result == BLOCKED) {
    return TURN;
  }
  return KEEP;
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <4-6>);
  for (int i = 0; i < 4; i++) {
    Action action = decide(step(t));
    if (action == TURN) {
      右を向く(t);
    }
  }
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII7NullResult: {
    title: 'NULLで伝える失敗',
    program: `#include <stddef.h>

Turtle *choose(Turtle *t, int enabled) {
  if (enabled == 0) {
    return NULL;
  }
  return t;
}

int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-6>);
  Turtle *selected = choose(t, 0);
  if (selected == NULL) {
    右を向く(t);
  }
  selected = choose(t, 1);
  if (selected != NULL) {
    前に進む(selected);
  }
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
