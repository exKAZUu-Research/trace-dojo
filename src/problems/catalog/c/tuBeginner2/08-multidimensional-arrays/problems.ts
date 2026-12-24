import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cTwoDimensionalArray1: {
    title: '二次元配列を使おう(1)',
    program: `int main(void) {
  int cmds[][2] = {{0, <1-4>}, {1, 1}, {0, 2}, {2, 3}, {0, 1}};
  Turtle *t = new_turtle(<0-5>, <0-4>);
  for (int i = 0; i < 5; i++) {
    int count = cmds[i][1];
    switch (cmds[i][0]) {
    case 0:
      for (int j = 0; j < count; j++) {
        前に進む(t);
      }
      break;
    case 1:
      for (int j = 0; j < count; j++) {
        右を向く(t);
      }
      break;
    case 2:
      for (int j = 0; j < count; j++) {
        左を向く(t);
      }
      break;
    }
  }
  return 0;
}`,
  },
  cTwoDimensionalArray3: {
    title: '二次元配列を使おう(2)',
    program: `enum { FORWARD, TURN_RIGHT, TURN_LEFT };

void move_turtle(Turtle *t, const int command[2]) {
  switch (command[0]) {
  case FORWARD:
    for (int i = 0; i < command[1]; i++) {
      前に進む(t);
    }
    break;
  case TURN_RIGHT:
    右を向く(t);
    break;
  case TURN_LEFT:
    左を向く(t);
    break;
  }
}

int main(void) {
  int cmds[][2] = {
      {FORWARD, <1-4>}, {TURN_RIGHT}, {FORWARD, 2}, {TURN_LEFT}, {FORWARD, 1}};
  Turtle *t = new_turtle(<0-5>, <0-3>);
  for (int i = 0; i < 5; i++) {
    move_turtle(t, cmds[i]);
  }
  return 0;
}`,
  },
  cTwoDimensionalArray5: {
    title: '二次元配列を使おう(3)',
    program: `#include <stddef.h>

enum { FORWARD, TURN_RIGHT, PUT_TURTLE };

int main(void) {
  int cmds[][3] = {
      {PUT_TURTLE, <0-3>, 2}, {TURN_RIGHT}, {FORWARD, 3}, {PUT_TURTLE, 3, <0-4>},
      {FORWARD, 2},       {TURN_RIGHT}, {FORWARD, 3},
  };
  Turtle *t = NULL;
  for (int i = 0; i < 7; i++) {
    switch (cmds[i][0]) {
    case PUT_TURTLE:
      // どこからも指されなくなった亀は、消えることとする。
      t = new_turtle(cmds[i][1], cmds[i][2]);
      break;
    case FORWARD:
      for (int j = 0; j < cmds[i][1]; j++) {
        前に進む(t);
      }
      break;
    case TURN_RIGHT:
      右を向く(t);
      break;
    }
  }
  return 0;
}`,
  },
  cTwoDimensionalArray6: {
    title: '二次元配列を使おう(4)',
    program: `enum { STOP, FORWARD, TURN_RIGHT, TURN_LEFT };

int main(void) {
  // 書かなかった要素は 0、つまり STOP になる。
  int cmds[3][5] = {
      {FORWARD, FORWARD, FORWARD},
      {FORWARD, TURN_RIGHT, FORWARD},
      {TURN_RIGHT, FORWARD, TURN_LEFT, FORWARD},
  };
  Turtle *turtles[3];
  for (int i = 0; i < 3; i++) {
    turtles[i] = new_turtle(i * 2 + <0-2>, <0-4>);
  }
  for (int i = 0; i < 3; i++) {
    for (int j = 0; cmds[i][j] != STOP; j++) {
      switch (cmds[i][j]) {
      case FORWARD:
        前に進む(turtles[i]);
        break;
      case TURN_RIGHT:
        右を向く(turtles[i]);
        break;
      case TURN_LEFT:
        左を向く(turtles[i]);
        break;
      }
    }
  }
  return 0;
}`,
  },
  cTwoDimensionalArray7: {
    title: '二次元配列を使おう(5)',
    program: `int main(void) {
  int grid[2][3] = {{0}};
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 3; j++) {
      grid[i][j] = i * 2 + j + <0-3>;
    }
  }
  Turtle *t = new_turtle(grid[1][2], grid[0][1]);
  前に進む(t);
  return 0;
}`,
  },
  cThreeDimensionalArray1: {
    title: '三次元配列を使おう(1)',
    program: `int main(void) {
  int a[2][3][2] = {
      {{<0-3>, 0}, {1, 1}, {0, 3}},
      {{5, <2-5>}, {2, 1}, {0, 4}},
  };
  Turtle *turtles[2];
  for (int i = 0; i < 2; i++) {
    turtles[i] = new_turtle(a[i][0][0], a[i][0][1]);
    for (int j = 1; j < 3; j++) {
      int count = a[i][j][1];
      switch (a[i][j][0]) {
      case 0:
        for (int k = 0; k < count; k++) {
          前に進む(turtles[i]);
        }
        break;
      case 1:
        for (int k = 0; k < count; k++) {
          右を向く(turtles[i]);
        }
        break;
      case 2:
        for (int k = 0; k < count; k++) {
          左を向く(turtles[i]);
        }
        break;
      }
    }
  }
  return 0;
}`,
  },
  cThreeDimensionalArray3: {
    title: '三次元配列を使おう(2)',
    program: `Turtle *run(const int route[3][2]) {
  Turtle *t = new_turtle(route[0][0], route[0][1]);
  for (int i = 1; i < 3; i++) {
    for (int j = 0; j < route[i][0]; j++) {
      右を向く(t);
    }
    for (int j = 0; j < route[i][1]; j++) {
      前に進む(t);
    }
  }
  return t;
}

int main(void) {
  const int routes[2][3][2] = {
      {{<0-3>, 1}, {0, 2}, {1, 1}},
      {{5, <3-6>}, {1, 1}, {1, 2}},
  };
  Turtle *turtles[2];
  for (int i = 0; i < 2; i++) {
    turtles[i] = run(routes[i]);
  }
  return 0;
}`,
  },
  cThreeDimensionalArray5: {
    title: '三次元配列を使おう(3)',
    program: `int main(void) {
  int boxes[2][2][2] = {{{1, 0}, {0, 1}}, {{0, <0-4>}, {1, 0}}};
  int total = 0;
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 2; j++) {
      for (int k = 0; k < 2; k++) {
        total += boxes[i][j][k];
      }
    }
  }
  Turtle *t = new_turtle(total, <0-6>);
  前に進む(t);
  return 0;
}`,
  },
  cChallengeII8SelectedRowSum: {
    title: '選んだ行の合計',
    program: `int main(void) {
  int grid[2][2] = {{1, 2}, {<0-3>, 2}};
  int sum = 0;
  for (int j = 0; j < 2; j++) {
    sum += grid[1][j];
  }
  Turtle *t = new_turtle(sum, <0-5>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII8ColumnSum: {
    title: '列をたどる合計',
    program: `int main(void) {
  int grid[2][2] = {{1, <0-4>}, {3, 1}};
  int sum = 0;
  for (int i = 0; i < 2; i++) {
    sum += grid[i][1];
  }
  Turtle *t = new_turtle(sum, <0-5>);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII8DiagonalComparison: {
    title: '二つの要素を比べる',
    program: `int main(void) {
  int grid[2][2] = {{1, <0-4>}, {<0-5>, 4}};
  int x = grid[0][1];
  int y = grid[1][0];
  Turtle *t = new_turtle(x, y);
  if (grid[0][0] < grid[1][1]) {
    右を向く(t);
  } else {
    左を向く(t);
  }
  前に進む(t);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII8OmittedElements: {
    title: '省いた要素を含む合計',
    program: `int main(void) {
  int rows[2][3] = {{2}, {1, <0-3>}};
  int total = 0;
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 3; j++) {
      total += rows[i][j];
    }
  }
  Turtle *t = new_turtle(total, <0-5>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII8MatrixDependency: {
    title: '書き換えた要素を使う',
    program: `int main(void) {
  int grid[2][2] = {{<0-4>, <0-3>}, {1, 1}};
  grid[1][0] = grid[0][1] + 2;
  int x = grid[1][0];
  int y = grid[0][0] + 1;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  後に戻る(t);
  右を向く(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII8AliasedRow: {
    title: '行を指すポインタ',
    program: `int main(void) {
  int grid[2][2] = {{1, <0-3>}, {3, <0-5>}};
  int *row = grid[0];
  row[0] = row[1] + 2;
  int x = grid[0][0];
  int y = grid[1][1];
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII8LayerSelection: {
    title: '三次元配列の層を選ぶ',
    program: `int main(void) {
  int layers[2][1][2] = {{{1, 2}}, {{<0-6>, <0-6>}}};
  int layer = 0;
  layer++;
  int x = layers[layer][0][0];
  int y = layers[layer][0][1];
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  左を向く(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
  cChallengeII8CrossLayerSum: {
    title: '層をまたいで足す',
    program: `int main(void) {
  int layers[2][1][2] = {{{1, <2-5>}}, {{<0-4>, 1}}};
  int x = layers[0][0][0] + layers[1][0][0];
  int y = layers[0][0][1] - layers[1][0][1];
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  後に戻る(t);
  return 0;
}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
