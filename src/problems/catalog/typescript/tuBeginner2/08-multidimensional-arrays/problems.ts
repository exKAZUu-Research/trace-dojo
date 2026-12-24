import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptTwoDimensionalArray1: {
    title: '二次元配列(1)',
    program: `const arr: number[][] = [[0, 3], [1, 1], [0, 2], [2, 3], [0, 1]];
const t = new Turtle(<0-5>, <0-4>);
for (let i = 0; i < arr.length; i++) {
  const c = arr[i][1];
  switch (arr[i][0]) {
    case 0:
      for (let j = 0; j < c; j++) {
        t.前に進む();
      }
      break;
    case 1:
      for (let j = 0; j < c; j++) {
        t.右を向く();
      }
      break;
    case 2:
      for (let j = 0; j < c; j++) {
        t.左を向く();
      }
      break;
  }
}`,
  },
  typescriptTwoDimensionalArray2: {
    title: '二次元配列(2)',
    program: `const arr: number[][] = [[0, 3], [1], [0, 2], [2], [0, 1]];
const t = new Turtle(<0-5>, <0-3>);
for (let i = 0; i < arr.length; i++) {
  switch (arr[i][0]) {
    case 0:
      const c = arr[i][1];
      for (let j = 0; j < c; j++) {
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
}`,
  },
  typescriptTwoDimensionalArray3: {
    title: '二次元配列(3)',
    program: `const FORWARD = 0;
const TURN_RIGHT = 1;
const TURN_LEFT = 2;

function moveTurtle(t: Turtle, command: number[]): void {
  switch (command[0]) {
    case FORWARD:
      const steps = command[1];
      for (let j = 0; j < steps; j++) {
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

const arr: number[][] = [
  [FORWARD, 3],
  [TURN_RIGHT],
  [FORWARD, 2],
  [TURN_LEFT],
  [FORWARD, 1],
];
const t = new Turtle(<0-5>, <0-3>);
for (let i = 0; i < arr.length; i++) {
  moveTurtle(t, arr[i]);
}`,
  },
  typescriptTwoDimensionalArray4: {
    title: '二次元配列(4)',
    program: `const FORWARD = 0;
const TURN_RIGHT = 1;
const TURN_LEFT = 2;

const arr: number[][] = [
  [<0-5>, <0-3>],
  [FORWARD, 3],
  [TURN_RIGHT],
  [FORWARD, 2],
  [TURN_LEFT],
  [FORWARD, 1],
];

// 最初の行は、亀を置く位置。
const turtle = new Turtle(arr[0][0], arr[0][1]);
for (let i = 1; i < arr.length; i++) {
  const command = arr[i][0];
  switch (command) {
    case FORWARD:
      const steps = arr[i][1];
      for (let j = 0; j < steps; j++) {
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
}`,
  },
  typescriptTwoDimensionalArray5: {
    title: '二次元配列(5)',
    program: `const FORWARD = 0;
const TURN_RIGHT = 1;
const TURN_LEFT = 2;
const PUT_TURTLE = 3;

const arr: number[][] = [
  [PUT_TURTLE, <0-3>, <1-7>],
  [TURN_RIGHT],
  [FORWARD, 4],
  [PUT_TURTLE, 6, 0],
  [FORWARD, 3],
  [TURN_LEFT],
  [FORWARD, 2],
];

let turtle = new Turtle(arr[0][1], arr[0][2]);
for (let i = 1; i < arr.length; i++) {
  const command = arr[i][0];
  switch (command) {
    case PUT_TURTLE:
      // turtle変数が上書きされた場合、ガベージコレクションによって、
      // 元々参照されていた亀が消えるものとする。
      turtle = new Turtle(arr[i][1], arr[i][2]);
      break;
    case FORWARD:
      const steps = arr[i][1];
      for (let j = 0; j < steps; j++) {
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
}`,
  },
  typescriptTwoDimensionalArray6: {
    title: '二次元配列(6)',
    program: `const FORWARD = 0;
const TURN_RIGHT = 1;
const TURN_LEFT = 2;

const commands: number[][] = [
  [FORWARD, FORWARD, FORWARD, FORWARD],
  [FORWARD, FORWARD, TURN_RIGHT, FORWARD, FORWARD],
  [TURN_LEFT, FORWARD, TURN_RIGHT, FORWARD],
];

const turtles: Turtle[] = [];
for (let nthTurtle = 0; nthTurtle < commands.length; nthTurtle++) {
  turtles[nthTurtle] = new Turtle(nthTurtle + <0-4>, <0-3>);
}

for (let nthTurtle = 0; nthTurtle < commands.length; nthTurtle++) {
  for (let i = 0; i < commands[nthTurtle].length; i++) {
    const command = commands[nthTurtle][i];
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
}`,
  },
  typescriptThreeDimensionalArray1: {
    title: '三次元配列(1)',
    program: `const a: number[][][] = [
  [[<0-4>, <0-2>], [1, 1], [0, 3]],
  [[5, 2], [2, 1], [0, 4]],
];
const turtles: Turtle[] = [];
for (let i = 0; i < a.length; i++) {
  turtles[i] = new Turtle(a[i][0][0], a[i][0][1]);
  for (let j = 1; j < a[i].length; j++) {
    const c = a[i][j][1];
    switch (a[i][j][0]) {
      case 0:
        for (let k = 0; k < c; k++) {
          turtles[i].前に進む();
        }
        break;
      case 1:
        for (let k = 0; k < c; k++) {
          turtles[i].右を向く();
        }
        break;
      case 2:
        for (let k = 0; k < c; k++) {
          turtles[i].左を向く();
        }
        break;
    }
  }
}`,
  },
  typescriptThreeDimensionalArray2: {
    title: '三次元配列(2)',
    program: `const FORWARD = 0;
const RIGHT = 1;
const LEFT = 2;

const arr: number[][][] = [
  [[<0-5>, 0], [RIGHT, 1], [FORWARD, 1]],
  [[<1-4>, 1], [FORWARD, 3], [RIGHT, 2], [FORWARD, 1]],
  [[4, 5], [LEFT, 3], [FORWARD, 2]],
];
const turtles: Turtle[] = [];
for (let i = 0; i < arr.length; i++) {
  turtles[i] = new Turtle(arr[i][0][0], arr[i][0][1]);
  for (let j = 1; j < arr[i].length; j++) {
    const command = arr[i][j][0];
    const times = arr[i][j][1];
    switch (command) {
      case FORWARD:
        for (let k = 0; k < times; k++) {
          turtles[i].前に進む();
        }
        break;
      case RIGHT:
        for (let k = 0; k < times; k++) {
          turtles[i].右を向く();
        }
        break;
      case LEFT:
        for (let k = 0; k < times; k++) {
          turtles[i].左を向く();
        }
        break;
    }
  }
}`,
  },
  typescriptThreeDimensionalArray3: {
    title: '三次元配列(3)',
    program: `const FORWARD = 0;
const TURN_RIGHT = 1;
const TURN_LEFT = 2;

const arr: number[][][] = [
  [[<0-5>, 0], [FORWARD, FORWARD, TURN_RIGHT, FORWARD]],
  [[<2-7>, 3], [TURN_LEFT, FORWARD, FORWARD]],
];
const turtles: Turtle[] = [];
for (let i = 0; i < arr.length; i++) {
  turtles[i] = new Turtle(arr[i][0][0], arr[i][0][1]);
  for (let j = 0; j < arr[i][1].length; j++) {
    const command = arr[i][1][j];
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
}`,
  },
  typescriptThreeDimensionalArray4: {
    title: '三次元配列(4)',
    program: `const FORWARD = 0;
const TURN_RIGHT = 1;
const TURN_LEFT = 2;

const arr: number[][][] = [
  [[<2-5>, 1], [FORWARD, TURN_LEFT, FORWARD, FORWARD]],
  [[3, 2], [TURN_RIGHT, FORWARD, TURN_RIGHT]],
  [[1, 3], [FORWARD, FORWARD, TURN_LEFT, FORWARD, TURN_LEFT]],
  [[3, <3-5>], [TURN_RIGHT, FORWARD, FORWARD, TURN_RIGHT, FORWARD]],
];
const turtles: Turtle[] = [];
for (let i = 0; i < arr.length; i++) {
  turtles[i] = new Turtle(arr[i][0][0], arr[i][0][1]);
  for (let j = 0; j < arr[i][1].length; j++) {
    const command = arr[i][1][j];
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
}`,
  },
  typescriptChallengeII8SelectedRowSum: {
    title: '選んだ行の合計',
    program: `const grid: number[][] = [[1, 2], [<0-4>, 2]];
let sum = 0;
for (let j = 0; j < grid[1].length; j++) {
  sum += grid[1][j];
}
const t = new Turtle(sum, 1);
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8ColumnSum: {
    title: '列をたどる合計',
    program: `const grid: number[][] = [[1, 2], [3, <0-3>]];
let sum = 0;
for (let i = 0; i < grid.length; i++) {
  sum += grid[i][1];
}
const t = new Turtle(sum, 2);
t.前に進む();
t.右を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8DiagonalComparison: {
    title: '対角の値を比べる',
    program: `const grid: number[][] = [[1, <0-5>], [<0-6>, 4]];
const x = grid[0][1];
const y = grid[1][0];
const t = new Turtle(x, y);
if (grid[0][0] < grid[1][1]) {
  t.右を向く();
} else {
  t.左を向く();
}
t.前に進む();
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8RaggedRows: {
    title: '長さの違う行',
    program: `const rows: number[][] = [[2], [1, <0-4>]];
let total = 0;
for (let i = 0; i < rows.length; i++) {
  for (let j = 0; j < rows[i].length; j++) {
    total += rows[i][j];
  }
}
const t = new Turtle(total, 1);
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8MatrixDependency: {
    title: '書き換えたセルを使う',
    program: `const grid: number[][] = [[<0-5>, <0-5>], [3, 1]];
grid[1][0] = grid[0][1] + 2;
const x = grid[1][0];
const y = grid[0][0] + 1;
const t = new Turtle(x, y);
t.前に進む();
t.左を向く();
t.前に進む();
t.後に戻る();
t.右を向く();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8AliasedRow: {
    title: '行を指す別名',
    program: `const grid: number[][] = [[1, <1-6>], [3, <0-6>]];
const row = grid[0];
row[0] = row[1] + 1;
const x = grid[0][0];
const y = grid[1][1];
const t = new Turtle(x, y);
t.前に進む();
t.左を向く();
t.前に進む();
t.前に進む();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8LayerSelection: {
    title: '三次元配列の層を選ぶ',
    program: `const layers: number[][][] = [[[1, 2]], [[<0-6>, <0-6>]]];
let layer = 0;
layer++;
const x = layers[layer][0][0];
const y = layers[layer][0][1];
const t = new Turtle(x, y);
t.前に進む();
t.右を向く();
t.前に進む();
t.左を向く();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8CrossLayerSum: {
    title: '層をまたいで足す',
    program: `const layers: number[][][] = [[[1, <2-5>]], [[<0-4>, 1]]];
const x = layers[0][0][0] + layers[1][0][0];
const y = layers[0][0][1] - layers[1][0][1];
const t = new Turtle(x, y);
t.前に進む();
t.右を向く();
t.前に進む();
t.左を向く();
t.前に進む();
t.後に戻る();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8ReplaceNestedRow: {
    title: '層の中の行を交換',
    program: `const layers: number[][][] = [[[1, <0-6>]], [[<1-7>, 1]]];
const saved = layers[0][0];
layers[0][0] = layers[1][0];
const x = layers[0][0][0];
const y = saved[1];
const t = new Turtle(x, y);
t.前に進む();
t.左を向く();
t.前に進む();
t.後に戻る();`,
    generation: generation.exceptions,
  },
  typescriptChallengeII8RaggedVolume: {
    title: '三次元の長さをたどる',
    program: `const layers: number[][][] = [[[1], [1]], [[<1-5>]]];
let total = 0;
for (let i = 0; i < layers.length; i++) {
  for (let j = 0; j < layers[i].length; j++) {
    for (let k = 0; k < layers[i][j].length; k++) {
      total += layers[i][j][k];
    }
  }
}
const t = new Turtle(total, 1);
t.前に進む();
t.左を向く();
t.前に進む();`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
