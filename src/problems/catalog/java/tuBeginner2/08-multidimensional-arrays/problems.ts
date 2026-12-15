import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  twoDimensionalArray1: {
    title: '二次元配列(1)',
    program: `public class Main {
  public static void main(String[] args) {
    int [][] arr = { { 0, 3 }, { 1, 1 }, { 0, 2 },
                     { 2, 3 }, { 0, 1 }, };
    Turtle t = new Turtle();
    for (int i = 0; i < arr.length; i++) {
      int c = arr[i][1];
      switch (arr[i][0]) {
        case 0:
          for (int j = 0; j < c; j++) {
            t.前に進む();
          }
          break;
        case 1:
          for (int j = 0; j < c; j++) {
            t.右を向く();
          }
          break;
        case 2:
          for (int j = 0; j < c; j++) {
            t.左を向く();
          }
          break;
      }
    }
  }
}`,
  },
  twoDimensionalArray2: {
    title: '二次元配列(2)',
    program: `public class Main {
  public static void main(String[] args) {
    int [][] arr = { { 0, 3 }, { 1 }, { 0, 2 },
                     { 2 }, { 0, 1 }, };
    Turtle t = new Turtle();
    for (int i = 0; i < arr.length; i++) {
      switch (arr[i][0]) {
        case 0:
          int c = arr[i][1];
          for (int j = 0; j < c; j++) {
            t.前に進む();
          }
          break;
        case 1:
          t.右を向く();
          break;
        case 2:
          t.左を向く();
          break;
      }
    }
  }
}`,
  },
  twoDimensionalArray3: {
    title: '二次元配列(3)',
    program: `public class Main {
  private static final int FORWARD = 0;
  private static final int TURN_RIGHT = 1;
  private static final int TURN_LEFT = 2;

  public static void main(String[] args) {
    int[][] arr = {
      { FORWARD, 3 },
      { TURN_RIGHT },
      { FORWARD, 2 },
      { TURN_LEFT },
      { FORWARD, 1 }
    };

    Turtle t = new Turtle();
    for (int i = 0; i < arr.length; i++) {
      moveTurtle(t, arr[i]);
    }
  }

  private static void moveTurtle(Turtle t, int[] command) {
    switch (command[0]) {
      case FORWARD:
        int steps = command[1];
        for (int j = 0; j < steps; j++) {
          t.前に進む();
        }
        break;
      case TURN_RIGHT:
        t.右を向く();
        break;
      case TURN_LEFT:
        t.左を向く();
        break;
    }
  }
}`,
  },
  twoDimensionalArray4: {
    title: '二次元配列(4)',
    program: `public class Main {
  private static final int FORWARD = 0;
  private static final int TURN_RIGHT = 1;
  private static final int TURN_LEFT = 2;
  private static final int PUT_TURTLE = 3;

  public static void main(String[] args) {
    int[][] arr = {
      { PUT_TURTLE, 1, 2 },
      { FORWARD, 3 },
      { TURN_RIGHT },
      { FORWARD, 2 },
      { TURN_LEFT },
      { FORWARD, 1 }
    };

    Turtle turtle = null;
    for (int i = 0; i < arr.length; i++) {
      int command = arr[i][0];
      switch (command) {
        case PUT_TURTLE:
          turtle = new Turtle(arr[i][1], arr[i][2]);
          break;
        case FORWARD:
          int steps = arr[i][1];
          for (int j = 0; j < steps; j++) {
            turtle.前に進む();
          }
          break;
        case TURN_RIGHT:
          turtle.右を向く();
          break;
        case TURN_LEFT:
          turtle.左を向く();
          break;
      }
    }
  }
}`,
  },
  twoDimensionalArray5: {
    title: '二次元配列(5)',
    program: `public class Main {
  private static final int FORWARD = 0;
  private static final int TURN_RIGHT = 1;
  private static final int TURN_LEFT = 2;
  private static final int PUT_TURTLE = 3;

  public static void main(String[] args) {
    int[][] arr = {
      { PUT_TURTLE, 2, 2 },
      { TURN_RIGHT },
      { FORWARD, 4 },
      { PUT_TURTLE, 6, 0 },
      { FORWARD, 3 },
      { TURN_LEFT },
      { FORWARD, 2 }
    };

    Turtle turtle = null;
    for (int i = 0; i < arr.length; i++) {
      int command = arr[i][0];
      switch (command) {
        case PUT_TURTLE:
          // turtle変数が上書きされた場合、ガベージコレクションによって、
          // 元々参照されていた亀が消えるものとする。
          turtle = new Turtle(arr[i][1], arr[i][2]);
          break;
        case FORWARD:
          int steps = arr[i][1];
          for (int j = 0; j < steps; j++) {
            turtle.前に進む();
          }
          break;
        case TURN_RIGHT:
          turtle.右を向く();
          break;
        case TURN_LEFT:
          turtle.左を向く();
          break;
      }
    }
  }
}`,
  },
  twoDimensionalArray6: {
    title: '二次元配列(6)',
    program: `public class Main {
  private static final int FORWARD = 0;
  private static final int TURN_RIGHT = 1;
  private static final int TURN_LEFT = 2;

  public static void main(String[] args) {
    int[][] commands = {
      { FORWARD, FORWARD, FORWARD, FORWARD },
      { FORWARD, FORWARD, TURN_RIGHT, FORWARD, FORWARD },
      { TURN_LEFT, FORWARD, TURN_RIGHT, FORWARD }
    };

    Turtle[] turtles = new Turtle[commands.length];
    for (int nthTurtle = 0; nthTurtle < commands.length; nthTurtle++) {
      turtles[nthTurtle] = new Turtle(nthTurtle, 0);
    }

    for (int nthTurtle = 0; nthTurtle < commands.length; nthTurtle++) {
      for (int i = 0; i < commands[nthTurtle].length; i++) {
        int command = commands[nthTurtle][i];
        switch (command) {
          case FORWARD:
            turtles[nthTurtle].前に進む();
            break;
          case TURN_RIGHT:
            turtles[nthTurtle].右を向く();
            break;
          case TURN_LEFT:
            turtles[nthTurtle].左を向く();
            break;
        }
      }
    }
  }
}`,
  },
  threeDimensionalArray1: {
    title: '三次元配列(1)',
    program: `public class Main {
  public static void main(String[] args) {
    int[][][] a = { { {0, 0}, {1, 1}, {0, 3} },
                    { {5, 2}, {2, 1}, {0, 4} } };
    Turtle[] turtles = new Turtle[a.length];
    for (int i = 0; i < a.length; i++) {
      turtles[i] = new Turtle(a[i][0][0], a[i][0][1]);
      for (int j = 1; j < a[i].length; j++) {
        int c = a[i][j][1];
        switch (a[i][j][0]) {
          case 0:
            for (int k = 0; k < c; k++) {
              turtles[i].前に進む();
            }
            break;
          case 1:
            for (int k = 0; k < c; k++) {
              turtles[i].右を向く();
            }
            break;
          case 2:
            for (int k = 0; k < c; k++) {
              turtles[i].左を向く();
            }
            break;
        }
      }
    }
  }
}`,
  },
  threeDimensionalArray2: {
    title: '三次元配列(2)',
    program: `public class Main {
  private static final int FORWARD = 0;
  private static final int RIGHT = 1;
  private static final int LEFT = 2;

  public static void main(String[] args) {
    int[][][] arr = {
      { {0, 0}, {RIGHT, 1}, {FORWARD, 1} },
      { {3, 1}, {FORWARD, 3}, {RIGHT, 2}, {FORWARD, 1} },
      { {4, 5}, {LEFT, 3}, {FORWARD, 2} },
    };
    Turtle[] turtles = new Turtle[arr.length];
    for (int i = 0; i < arr.length; i++) {
      turtles[i] = new Turtle(arr[i][0][0], arr[i][0][1]);
      for (int j = 1; j < arr[i].length; j++) {
        int command = arr[i][j][0];
        int times = arr[i][j][1];
        switch (command) {
          case FORWARD:
            for (int k = 0; k < times; k++) {
              turtles[i].前に進む();
            }
            break;
          case RIGHT:
            for (int k = 0; k < times; k++) {
              turtles[i].右を向く();
            }
            break;
          case LEFT:
            for (int k = 0; k < times; k++) {
              turtles[i].左を向く();
            }
            break;
        }
      }
    }
  }
}`,
  },
  threeDimensionalArray3: {
    title: '三次元配列(3)',
    program: `public class Main {
  private static final int FORWARD = 0;
  private static final int TURN_RIGHT = 1;
  private static final int TURN_LEFT = 2;

  public static void main(String[] args) {
    int[][][] arr = {
      { {0, 0}, {FORWARD, FORWARD, TURN_RIGHT, FORWARD} },
      { {2, 3}, {TURN_LEFT, FORWARD, FORWARD} }
    };
    Turtle[] turtles = new Turtle[arr.length];
    for (int i = 0; i < arr.length; i++) {
      turtles[i] = new Turtle(arr[i][0][0], arr[i][0][1]);
      for (int j = 0; j < arr[i][1].length; j++) {
        int command = arr[i][1][j];
        switch (command) {
          case FORWARD:
            turtles[i].前に進む();
            break;
          case TURN_RIGHT:
            turtles[i].右を向く();
            break;
          case TURN_LEFT:
            turtles[i].左を向く();
            break;
        }
      }
    }
  }
}`,
  },
  threeDimensionalArray4: {
    title: '三次元配列(4)',
    program: `public class Main {
  private static final int FORWARD = 0;
  private static final int TURN_RIGHT = 1;
  private static final int TURN_LEFT = 2;

  public static void main(String[] args) {
    int[][][] arr = {
      { {2, 1}, {FORWARD, TURN_LEFT, FORWARD, FORWARD} },
      { {3, 2}, {TURN_RIGHT, FORWARD, TURN_RIGHT} },
      { {1, 3}, {FORWARD, FORWARD, TURN_LEFT, FORWARD, TURN_LEFT} },
      { {3, 3}, {TURN_RIGHT, FORWARD, FORWARD, TURN_RIGHT, FORWARD} }
    };
    Turtle[] turtles = new Turtle[arr.length];
    for (int i = 0; i < arr.length; i++) {
      turtles[i] = new Turtle(arr[i][0][0], arr[i][0][1]);
      for (int j = 0; j < arr[i][1].length; j++) {
        int command = arr[i][1][j];
        switch (command) {
          case FORWARD:
            turtles[i].前に進む();
            break;
          case TURN_RIGHT:
            turtles[i].右を向く();
            break;
          case TURN_LEFT:
            turtles[i].左を向く();
            break;
        }
      }
    }
  }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner2L8CellRead',
    '二次元配列の要素',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    int[][] values = {{0, ${variant}}, {0, 0}};
    int x = values[0][1];
    Turtle t = new Turtle(x, 0);
  }
}

`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L8CellUpdate',
    '二次元配列の更新',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    int[][] values = {{0, 0}, {0, 0}};
    values[0][1] = ${variant};
    int x = values[0][1];
    Turtle t = new Turtle(x, 0);
  }
}

`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner2L8LayerRead',
    '三次元配列の要素',
    (variant) => `
public class Main {
  public static void main(String[] args) {
    int[][][] values = {{{0}}, {{${variant}}}};
    int x = values[1][0][0];
    Turtle t = new Turtle(x, 0);
  }
}

`
  ),

  challengeII8SelectedRowSum: {
    generation: generation.exceptions,
    title: '選んだ行の合計',
    program: `public class Main {
    public static void main(String[] args) {
        int[][] grid = {{1, 2}, {2, 2}};
        int sum = 0;
        for (int j = 0; j < grid[1].length; j++) {
            sum += grid[1][j];
        }
        Turtle t = new Turtle(sum, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeII8ColumnSum: {
    generation: generation.exceptions,
    title: '列をたどる合計',
    program: `public class Main {
    public static void main(String[] args) {
        int[][] grid = {{1, 2}, {3, 1}};
        int sum = 0;
        for (int i = 0; i < grid.length; i++) {
            sum += grid[i][1];
        }
        Turtle t = new Turtle(sum, 2);
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeII8DiagonalComparison: {
    generation: generation.exceptions,
    title: '対角の値を比べる',
    program: `public class Main {
    public static void main(String[] args) {
        int[][] grid = {{1, 2}, {3, 4}};
        int x = grid[0][1];
        int y = grid[1][0];
        Turtle t = new Turtle(x, y);
        if (grid[0][0] < grid[1][1]) {
            t.右を向く();
        } else {
            t.左を向く();
        }
        t.前に進む();
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeII8RaggedRows: {
    generation: generation.exceptions,
    title: '長さの違う行',
    program: `public class Main {
    public static void main(String[] args) {
        int[][] rows = {{2}, {1, 2}};
        int total = 0;
        for (int i = 0; i < rows.length; i++) {
            for (int j = 0; j < rows[i].length; j++) {
                total += rows[i][j];
            }
        }
        Turtle t = new Turtle(total, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeII8MatrixDependency: {
    generation: generation.exceptions,
    title: '書き換えたセルを使う',
    program: `public class Main {
    public static void main(String[] args) {
        int[][] grid = {{1, 2}, {3, 1}};
        grid[1][0] = grid[0][1] + 2;
        int x = grid[1][0];
        int y = grid[0][0] + 1;
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.後に戻る();
        t.右を向く();
    }
}`,
  },
  challengeII8AliasedRow: {
    generation: generation.exceptions,
    title: '行を指す別名',
    program: `public class Main {
    public static void main(String[] args) {
        int[][] grid = {{1, 2}, {3, 1}};
        int[] row = grid[0];
        row[0] = row[1] + 1;
        int x = grid[0][0];
        int y = grid[1][1];
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  challengeII8LayerSelection: {
    generation: generation.exceptions,
    title: '三次元配列の層を選ぶ',
    program: `public class Main {
    public static void main(String[] args) {
        int[][][] layers = {{{1, 2}}, {{3, 1}}};
        int layer = 0;
        layer++;
        int x = layers[layer][0][0];
        int y = layers[layer][0][1];
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.左を向く();
    }
}`,
  },
  challengeII8CrossLayerSum: {
    generation: generation.exceptions,
    title: '層をまたいで足す',
    program: `public class Main {
    public static void main(String[] args) {
        int[][][] layers = {{{1, 2}}, {{2, 1}}};
        int x = layers[0][0][0] + layers[1][0][0];
        int y = layers[0][0][1] - layers[1][0][1];
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeII8ReplaceNestedRow: {
    generation: generation.exceptions,
    title: '層の中の行を交換',
    program: `public class Main {
    public static void main(String[] args) {
        int[][][] layers = {{{1, 2}}, {{3, 1}}};
        int[] saved = layers[0][0];
        layers[0][0] = layers[1][0];
        int x = layers[0][0][0];
        int y = saved[1];
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeII8RaggedVolume: {
    generation: generation.exceptions,
    title: '三次元の長さをたどる',
    program: `public class Main {
    public static void main(String[] args) {
        int[][][] layers = {{{1}, {1}}, {{1}}};
        int total = 0;
        for (int i = 0; i < layers.length; i++) {
            for (int j = 0; j < layers[i].length; j++) {
                for (int k = 0; k < layers[i][j].length; k++) {
                    total += layers[i][j][k];
                }
            }
        }
        Turtle t = new Turtle(total, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
} as const;
