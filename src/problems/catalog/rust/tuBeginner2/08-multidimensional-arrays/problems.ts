import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustTwoDimensionalArray1: {
    title: '二次元配列(1)',
    program: `fn main() {
    let arr = [[0, 3], [1, 1], [0, <1-3>], [2, 3], [0, 1]];
    let mut t = Turtle::new(<0-4>, <1-3>);
    for i in 0..arr.len() {
        let c = arr[i][1];
        match arr[i][0] {
            0 => {
                for _ in 0..c {
                    t.前に進む();
                }
            }
            1 => {
                for _ in 0..c {
                    t.右を向く();
                }
            }
            _ => {
                for _ in 0..c {
                    t.左を向く();
                }
            }
        }
    }
}`,
  },
  rustTwoDimensionalArray2: {
    title: '二次元配列(2)',
    program: `fn main() {
    let arr = vec![vec![0, 3], vec![1], vec![0, <1-3>], vec![2], vec![0, 1]];
    let mut t = Turtle::new(<0-5>, <0-3>);
    for row in &arr {
        if row.len() == 2 {
            for _ in 0..row[1] {
                t.前に進む();
            }
        } else if row[0] == 1 {
            t.右を向く();
        } else {
            t.左を向く();
        }
    }
}`,
  },
  rustTwoDimensionalArray3: {
    title: '二次元配列(3)',
    program: `const FORWARD: i32 = 0;
const TURN_RIGHT: i32 = 1;
const TURN_LEFT: i32 = 2;

fn main() {
    let arr = [
        [FORWARD, 3],
        [TURN_RIGHT, 1],
        [FORWARD, <1-3>],
        [TURN_LEFT, 1],
        [FORWARD, 1],
    ];
    let mut t = Turtle::new(<0-5>, <0-3>);
    for command in &arr {
        move_turtle(&mut t, command);
    }
}

fn move_turtle(t: &mut Turtle, command: &[i32]) {
    match command[0] {
        FORWARD => {
            for _ in 0..command[1] {
                t.前に進む();
            }
        }
        TURN_RIGHT => t.右を向く(),
        TURN_LEFT => t.左を向く(),
        _ => {}
    }
}`,
  },
  rustTwoDimensionalArray5: {
    title: '二次元配列(4)',
    program: `const FORWARD: i32 = 0;
const TURN_LEFT: i32 = 1;
const PUT_TURTLE: i32 = 2;

fn main() {
    let arr = [
        [FORWARD, 4, 0],
        [PUT_TURTLE, <3-6>, <0-4>],
        [FORWARD, 3, 0],
        [TURN_LEFT, 0, 0],
        [FORWARD, 2, 0],
    ];
    let mut t = Turtle::new(<0-3>, 2);
    for row in arr {
        match row[0] {
            FORWARD => {
                for _ in 0..row[1] {
                    t.前に進む();
                }
            }
            TURN_LEFT => t.左を向く(),
            // 変数tを上書きすると、元の亀は消える。
            _ => t = Turtle::new(row[1], row[2]),
        }
    }
}`,
  },
  rustTwoDimensionalArray6: {
    title: '二次元配列(5)',
    program: `const FORWARD: i32 = 0;
const TURN_RIGHT: i32 = 1;
const TURN_LEFT: i32 = 2;

fn main() {
    let commands = [
        [FORWARD, FORWARD, FORWARD, FORWARD],
        [FORWARD, TURN_RIGHT, FORWARD, FORWARD],
        [TURN_RIGHT, FORWARD, TURN_LEFT, TURN_LEFT],
    ];
    let mut turtles = Vec::new();
    for i in 0..3 {
        turtles.push(Turtle::new(i + <0-2>, <0-3>));
    }
    for i in 0..commands.len() {
        for command in commands[i] {
            match command {
                FORWARD => turtles[i].前に進む(),
                TURN_RIGHT => turtles[i].右を向く(),
                _ => turtles[i].左を向く(),
            }
        }
    }
}`,
  },
  rustThreeDimensionalArray1: {
    title: '三次元配列(1)',
    program: `fn main() {
    let a = [[[<0-3>, 0], [1, 1], [0, 2]], [[5, <2-4>], [2, 1], [0, 3]]];
    let mut turtles = Vec::new();
    for i in 0..a.len() {
        turtles.push(Turtle::new(a[i][0][0], a[i][0][1]));
        for j in 1..a[i].len() {
            let c = a[i][j][1];
            match a[i][j][0] {
                0 => {
                    for _ in 0..c {
                        turtles[i].前に進む();
                    }
                }
                1 => {
                    for _ in 0..c {
                        turtles[i].右を向く();
                    }
                }
                _ => {
                    for _ in 0..c {
                        turtles[i].左を向く();
                    }
                }
            }
        }
    }
}`,
  },
  rustThreeDimensionalArray3: {
    title: '三次元配列(2)',
    program: `const FORWARD: i32 = 0;
const TURN_RIGHT: i32 = 1;
const TURN_LEFT: i32 = 2;

fn main() {
    let arr = vec![
        vec![vec![<0-3>, 0], vec![FORWARD, FORWARD, TURN_RIGHT, FORWARD]],
        vec![vec![<3-6>, 3], vec![TURN_LEFT, FORWARD, FORWARD]],
    ];
    let mut turtles = Vec::new();
    for i in 0..arr.len() {
        let mut t = Turtle::new(arr[i][0][0], arr[i][0][1]);
        for command in &arr[i][1] {
            match *command {
                FORWARD => t.前に進む(),
                TURN_RIGHT => t.右を向く(),
                TURN_LEFT => t.左を向く(),
                _ => {}
            }
        }
        turtles.push(t);
    }
}`,
  },
  rustChallengeII8SelectedRowSum: {
    title: '選んだ行の合計',
    program: `fn main() {
    let grid = [[1, 2], [<1-4>, 2]];
    let mut sum = 0;
    for value in grid[1] {
        sum += value;
    }
    let mut t = Turtle::new(sum, <0-6>);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.exceptions,
  },
  rustChallengeII8ColumnSum: {
    title: '列をたどる合計',
    program: `fn main() {
    let grid = [[1, 2], [3, <0-3>]];
    let mut sum = 0;
    for i in 0..grid.len() {
        sum += grid[i][1];
    }
    let mut t = Turtle::new(sum, <0-6>);
    t.前に進む();
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.exceptions,
  },
  rustChallengeII8DiagonalComparison: {
    title: '対角の値を比べる',
    program: `fn main() {
    let grid = [[<0-3>, <1-5>], [<1-6>, 4]];
    let mut t = Turtle::new(grid[0][1], grid[1][0]);
    if grid[0][0] < grid[1][1] {
        t.右を向く();
    } else {
        t.左を向く();
    }
    t.前に進む();
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.exceptions,
  },
  rustChallengeII8MatrixDependency: {
    title: '書き換えたセルを使う',
    program: `fn main() {
    let mut grid = [[1, <1-4>], [0, 1]];
    grid[1][0] = grid[0][1] + 2;
    grid[0][0] += grid[1][0];
    let mut t = Turtle::new(grid[1][0], grid[0][0] - 2);
    t.前に進む();
    t.左を向く();
    t.前に進む();
    t.後に戻る();
}`,
    generation: generation.exceptions,
  },
  rustChallengeII8CopiedRow: {
    title: '写した行を書き換える',
    program: `fn main() {
    let grid = [[<1-4>, 0], [3, 1]];
    let mut row = grid[0];
    row[0] += 2;
    row[1] = row[0] - 1;
    let mut t = Turtle::new(row[1], grid[0][0]);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.exceptions,
  },
  rustChallengeII8BorrowedRow: {
    title: '借りた行を書き換える',
    program: `fn main() {
    let mut grid = [[1, <1-4>], [3, 1]];
    let row = &mut grid[0];
    row[0] = row[1] + 1;
    let mut t = Turtle::new(grid[0][0], grid[1][1]);
    t.前に進む();
    t.左を向く();
    t.前に進む();
    t.前に進む();
}`,
    generation: generation.exceptions,
  },
  rustChallengeII8LayerSelection: {
    title: '三次元配列の層を選ぶ',
    program: `fn main() {
    let layers = [[[1, 2], [0, 3]], [[<0-3>, 1], [<3-6>, <1-5>]]];
    let mut layer = 0;
    layer += 1;
    let x = layers[layer][1][0];
    let y = layers[layer][1][1];
    let mut t = Turtle::new(x, y);
    for _ in 0..layers[layer][0][1] {
        t.前に進む();
    }
    t.右を向く();
    t.前に進む();
    t.左を向く();
}`,
    generation: generation.exceptions,
  },
  rustChallengeII8RaggedVolume: {
    title: '三次元の長さをたどる',
    program: `fn main() {
    let layers = vec![vec![vec![1], vec![1, <0-3>]], vec![vec![1]]];
    let mut total = 0;
    for layer in &layers {
        for row in layer {
            for value in row {
                total += value;
            }
        }
    }
    let mut t = Turtle::new(total, <0-6>);
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.exceptions,
  },
} as const satisfies Record<string, Problem>;
