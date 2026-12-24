import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartTwoDimensionalArray1: {
    title: '二次元リスト(1)',
    program: `void main() {
  final commands = [
    [0, <2-4>],
    [1, 1],
    [0, <1-3>],
    [2, 1],
    [0, 1],
  ];
  final t = Turtle(<0-5>, <0-3>);
  for (var i = 0; i < commands.length; i++) {
    final count = commands[i][1];
    for (var j = 0; j < count; j++) {
      switch (commands[i][0]) {
        case 0:
          t.forward();
        case 1:
          t.turnRight();
        case 2:
          t.turnLeft();
      }
    }
  }
}`,
  },
  dartTwoDimensionalArray2: {
    title: '二次元リスト(2)',
    program: `void main() {
  final commands = [
    [0, <2-4>],
    [1],
    [0, <1-3>],
    [2],
    [0, 1],
  ];
  final t = Turtle(<0-5>, <0-3>);
  for (final row in commands) {
    switch (row[0]) {
      case 0:
        for (var j = 0; j < row[1]; j++) {
          t.forward();
        }
      case 1:
        t.turnRight();
      case 2:
        t.turnLeft();
    }
  }
}`,
  },
  dartTwoDimensionalArray3: {
    title: '二次元リスト(3)',
    program: `const moveForward = 0;
const turnRight = 1;
const turnLeft = 2;

void main() {
  final commands = [
    [moveForward, <2-4>],
    [turnRight],
    [moveForward, <1-3>],
    [turnLeft],
    [moveForward, 1],
  ];
  final t = Turtle(<0-5>, <0-3>);
  for (final command in commands) {
    moveTurtle(t, command);
  }
}

void moveTurtle(Turtle t, List<int> command) {
  switch (command[0]) {
    case moveForward:
      for (var j = 0; j < command[1]; j++) {
        t.forward();
      }
    case turnRight:
      t.turnRight();
    case turnLeft:
      t.turnLeft();
  }
}`,
  },
  dartTwoDimensionalArray5: {
    title: '二次元リスト(4)',
    program: `const putTurtle = 0;
const moveForward = 1;
const turnRight = 2;

void main() {
  final commands = [
    [turnRight],
    [moveForward, <3-7>],
    [putTurtle, <3-7>, 1],
    [moveForward, 3],
    [turnRight],
  ];
  var t = Turtle(0, 0);
  for (final command in commands) {
    switch (command[0]) {
      case putTurtle:
        // 変数 t が上書きされると、ガベージコレクションによって、
        // 元々参照されていた亀が消えるものとする。
        t = Turtle(command[1], command[2]);
      case moveForward:
        for (var i = 0; i < command[1]; i++) {
          t.forward();
        }
      case turnRight:
        t.turnRight();
    }
  }
}`,
  },
  dartTwoDimensionalArray6: {
    title: '二次元リスト(5)',
    program: `const moveForward = 0;
const turnRight = 1;
const turnLeft = 2;

void main() {
  final commands = [
    [moveForward, moveForward, moveForward, moveForward],
    [moveForward, moveForward, turnRight, moveForward, moveForward],
    [turnLeft, turnLeft, moveForward, moveForward],
  ];
  final turtles = [Turtle(0, <0-3>), Turtle(<2-4>, 0), Turtle(6, <3-7>)];
  for (var i = 0; i < commands.length; i++) {
    for (final command in commands[i]) {
      switch (command) {
        case moveForward:
          turtles[i].forward();
        case turnRight:
          turtles[i].turnRight();
        case turnLeft:
          turtles[i].turnLeft();
      }
    }
  }
}`,
  },
  dartThreeDimensionalArray1: {
    title: '三次元リスト(1)',
    program: `void main() {
  final commands = [
    [
      [<0-3>, 0],
      [1, 1],
      [0, 3],
    ],
    [
      [5, <1-3>],
      [2, 1],
      [0, <2-5>],
    ],
  ];
  final turtles = <Turtle>[];
  for (var i = 0; i < commands.length; i++) {
    turtles.add(Turtle(commands[i][0][0], commands[i][0][1]));
    for (var j = 1; j < commands[i].length; j++) {
      for (var k = 0; k < commands[i][j][1]; k++) {
        switch (commands[i][j][0]) {
          case 0:
            turtles[i].forward();
          case 1:
            turtles[i].turnRight();
          case 2:
            turtles[i].turnLeft();
        }
      }
    }
  }
}`,
  },
  dartThreeDimensionalArray3: {
    title: '三次元リスト(2)',
    program: `const moveForward = 0;
const turnRight = 1;
const turnLeft = 2;

void main() {
  final plans = [
    [
      [<0-3>, 0],
      [moveForward, moveForward, turnRight, moveForward],
    ],
    [
      [<4-7>, <3-7>],
      [turnLeft, moveForward, moveForward],
    ],
  ];
  final turtles = <Turtle>[];
  for (final plan in plans) {
    final t = Turtle(plan[0][0], plan[0][1]);
    turtles.add(t);
    for (final command in plan[1]) {
      switch (command) {
        case moveForward:
          t.forward();
        case turnRight:
          t.turnRight();
        case turnLeft:
          t.turnLeft();
      }
    }
  }
  turtles[0].forward();
}`,
  },
  dartChallengeII8ColumnSum: {
    title: '列をたどる合計',
    program: `void main() {
  final grid = [
    [1, 2],
    [3, <0-4>],
  ];
  var sum = 0;
  for (var i = 0; i < grid.length; i++) {
    sum += grid[i][1];
  }
  final t = Turtle(sum, <0-6>);
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.exceptions,
  },
  dartChallengeII8RaggedRows: {
    title: '長さの違う行',
    program: `void main() {
  final rows = [
    [<1-4>],
    [1, 2],
  ];
  var total = 0;
  for (var i = 0; i < rows.length; i++) {
    for (var j = 0; j < rows[i].length; j++) {
      total += rows[i][j];
    }
  }
  final t = Turtle(total, <0-6>);
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.exceptions,
  },
  dartChallengeII8MatrixDependency: {
    title: '書き換えた要素を使う',
    program: `void main() {
  final grid = [
    [1, <0-4>],
    [6, 1],
  ];
  grid[1][0] = grid[0][1] + 2;
  final x = grid[1][0];
  final y = grid[0][0] + <1-4>;
  final t = Turtle(x, y);
  t.forward();
  t.turnLeft();
  t.forward();
  t.backward();
  t.turnRight();
}`,
    generation: generation.exceptions,
  },
  dartChallengeII8AliasedRow: {
    title: '行を指す別名',
    program: `void main() {
  final grid = [
    [1, <1-5>],
    [3, <0-5>],
  ];
  final row = grid[0];
  row[0] = row[1] + 1;
  final x = grid[0][0];
  final y = grid[1][1];
  final t = Turtle(x, y);
  t.forward();
  t.turnLeft();
  t.forward();
  t.forward();
}`,
    generation: generation.exceptions,
  },
  dartChallengeII8LayerSelection: {
    title: '三次元リストの層を選ぶ',
    program: `void main() {
  final layers = [
    [
      [1, 2],
    ],
    [
      [<0-6>, <0-6>],
    ],
  ];
  var layer = 0;
  layer++;
  final x = layers[layer][0][0];
  final y = layers[layer][0][1];
  final t = Turtle(x, y);
  t.forward();
  t.turnRight();
  t.forward();
  t.turnLeft();
}`,
    generation: generation.exceptions,
  },
  dartChallengeII8ReplaceNestedRow: {
    title: '層の中の行を入れ替える',
    program: `void main() {
  final layers = [
    [
      [1, <0-6>],
    ],
    [
      [<1-7>, 1],
    ],
  ];
  final saved = layers[0][0];
  layers[0][0] = layers[1][0];
  final x = layers[0][0][0];
  final y = saved[1];
  final t = Turtle(x, y);
  t.forward();
  t.turnLeft();
  t.forward();
  t.backward();
}`,
    generation: generation.exceptions,
  },
  dartChallengeII8RaggedVolume: {
    title: '三次元の長さをたどる',
    program: `void main() {
  final layers = [
    [
      [<1-4>],
      [1],
    ],
    [
      [1],
    ],
  ];
  var total = 0;
  for (var i = 0; i < layers.length; i++) {
    for (var j = 0; j < layers[i].length; j++) {
      for (var k = 0; k < layers[i][j].length; k++) {
        total += layers[i][j][k];
      }
    }
  }
  final t = Turtle(total, <0-6>);
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
