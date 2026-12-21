import { edits } from '../edits';
import { program } from '../program';

export const problems = {
  fixedArray: {
    title: '配列の位置と値を調べよう',
    program: program(`const int count = 3;
int values[count] = {2, 5, 1};
int x = values[1];
Turtle 亀(x, count);`),
  },
  resizeVector: {
    title: '可変長の配列を編集しよう',
    program: program(
      `std::vector<int> values = {2, 2};
values[0] = 3;
values.pop_back();
values.push_back(1);
int count = values.size();
Turtle 亀(count, values[0] + values.back());`,
      ['vector']
    ),
  },
  visitArray: {
    title: '添字を使って順番に進もう',
    program: program(`Turtle 亀(2, 2);
int turns[3] = {0, 1, 0};
for (int i = 0; i < 3; i++) {
  if (turns[i] == 1) {
    亀.右を向く();
  }
  亀.前に進む();
}`),
  },
  searchVector: {
    title: '条件に合う位置を探そう',
    program: program(
      `std::vector<int> values = {2, 1, 5, 3};
int position = 0;
int count = values.size();
for (int i = 0; i < count; i++) {
  if (values[i] >= 3) {
    position = i;
    break;
  }
}
Turtle 亀(position, values[position]);`,
      ['vector']
    ),
  },
  arrayTotal: {
    title: '合計と件数を求めよう',
    program: program(`int values[3] = {2, 1, 3};
int total = 0;
int count = 0;
for (int i = 0; i < 3; i++) {
  total += values[i];
  if (values[i] >= 2) {
    count++;
  }
}
Turtle 亀(total, count);`),
  },
  rangeLoop: {
    title: '要素を一つずつ受け取ろう',
    program: program(
      `std::vector<int> values = {2, 4, 1};
int largest = 0;
for (int value : values) {
  if (value > largest) {
    largest = value;
  }
}
Turtle 亀(largest, values.size());`,
      ['vector']
    ),
  },
  gridTotal: {
    title: '二次元配列を更新して走査しよう',
    program: program(`int grid[2][2] = {{1, 1}, {0, 1}};
grid[1][0] = 2;
int total = 0;
for (int i = 0; i < 2; i++) {
  for (int j = 0; j < 2; j++) {
    total += grid[i][j];
  }
}
Turtle 亀(total, grid[1][0]);`),
  },
  jaggedTotal: {
    title: '長さが異なる行を順番に調べよう',
    program: program(
      `std::vector<std::vector<int>> rows = {{1}, {2, 1}};
int total = 0;
for (std::vector<int> row : rows) {
  for (int value : row) {
    total += value;
  }
}
Turtle 亀(total, rows[1].size());`,
      ['vector']
    ),
  },
  readPosition: {
    title: '配列から座標を取り出そう',
    program: program(`int values[3] = {4, 1, 3};
int x = values[0];
Turtle 亀(x, values[2]);`),
    generation: edits('array'),
  },
  vectorReplacement: {
    title: '可変長の配列の要素を置き換えよう',
    program: program(
      `std::vector<int> values = {4, 2};
values[1] = 3;
Turtle 亀(values.size(), values.back());`,
      ['vector']
    ),
    generation: edits('member'),
  },
  findSmall: {
    title: '条件に合う要素を探そう',
    program: program(`int values[3] = {4, 2, 1};
int found = 0;
for (int value : values) {
  if (value <= 2) {
    found = value;
    break;
  }
}
Turtle 亀(found, 1);`),
    generation: edits('comparisonOperator'),
  },
  accumulateValues: {
    title: '配列の値を集めよう',
    program: program(
      `std::vector<int> values = {1, 2};
int x = 3;
for (int value : values) {
  x -= value;
}
Turtle 亀(x, values.size());`,
      ['vector']
    ),
    generation: edits('assignmentOperator'),
  },
  rowCoordinates: {
    title: '表の中の位置を調べよう',
    program: program(`int grid[2][2] = {{4, 1}, {2, 5}};
int y = grid[1][1];
Turtle 亀(2, y);`),
    generation: edits('array'),
  },
  selectCell: {
    title: '添字と値の対応を確かめよう',
    program: program(`int values[2] = {2, 5};
int x = values[1];
Turtle 亀(x, 3);`),
    generation: edits('array'),
  },
  changeElement: {
    title: '追加した後の配列を追おう',
    program: program(
      `std::vector<int> values = {1, 4};
values.push_back(2);
values[0] = 3;
Turtle 亀(values[0], values.back());`,
      ['vector']
    ),
    generation: edits('array'),
  },
  findFirst: {
    title: '条件を満たす最初の値を求めよう',
    program: program(
      `std::vector<int> values = {1, 3, 5};
int match = 0;
for (int value : values) {
  if (value > 3) {
    match = value;
    break;
  }
}
Turtle 亀(2, match);`,
      ['vector']
    ),
    generation: edits('comparisonOperator'),
  },
  countEntries: {
    title: '条件に合う要素を数えよう',
    program: program(`int marks[3] = {2, 1, 2};
int count = 0;
for (int mark : marks) {
  if (mark == 2) {
    count++;
  }
}
Turtle 亀(count, 4);`),
    generation: edits('comparisonOperator'),
  },
  columnTotal: {
    title: '表の値をまとめよう',
    program: program(`int grid[2][2] = {{1, 3}, {2, 1}};
int total = grid[0][1] + grid[1][1];
Turtle 亀(3, total);`),
    generation: edits('arithmeticOperator'),
  },
  arrayPoint: {
    title: '配列の要素を座標にしよう',
    program: program(`int marks[2] = {3, 1};
int x = marks[1];
Turtle 亀(x, marks[0]);`),
    generation: edits('array'),
  },
  vectorTail: {
    title: '末尾の変化を調べよう',
    program: program(
      `std::vector<int> values = {1, 4, 3};
values.pop_back();
Turtle 亀(values[0], values.back());`,
      ['vector']
    ),
    generation: edits('array'),
  },
  updateEntry: {
    title: '要素の変化を確かめよう',
    program: program(`int values[2] = {2, 3};
values[1]++;
Turtle 亀(values[0], values[1]);`),
    generation: edits('updateOperator'),
  },
  filteredWalk: {
    title: '条件に応じて進もう',
    program: program(`Turtle 亀(3, 1);
int steps[3] = {1, 2, 3};
for (int step : steps) {
  if (step >= 2) {
    亀.前に進む();
  }
}`),
    generation: edits('comparisonOperator'),
  },
  combinePair: {
    title: '配列の値から距離を求めよう',
    program: program(
      `std::vector<int> values = {1, 2};
values.push_back(4);
int distance = values.back() - values[1];
Turtle 亀(distance, values[0]);`,
      ['vector']
    ),
    generation: edits('arithmeticOperator'),
  },
  searchMark: {
    title: '値を見つけたところで止まろう',
    program: program(`int marks[3] = {1, 3, 2};
int count = 0;
for (int mark : marks) {
  if (mark == 3) {
    break;
  }
  count++;
}
Turtle 亀(count, 2);`),
    generation: edits('comparisonOperator'),
  },
  gridChange: {
    title: 'マスを書き換えて値を拾おう',
    program: program(`int grid[2][2] = {{1, 2}, {4, 5}};
grid[0][1] = grid[1][0];
Turtle 亀(grid[0][1], grid[1][1]);`),
    generation: edits('array'),
  },
  pairedValues: {
    title: '二つの配列を組み合わせよう',
    program: program(`int keys[2] = {1, 0};
int values[2] = {2, 3};
values[keys[0]]++;
int x = values[keys[1]];
Turtle 亀(x, values[1]);`),
    generation: edits('array'),
  },
  sumRows: {
    title: '長さの違う行を集計しよう',
    program: program(
      `std::vector<std::vector<int>> rows = {{2, 1}, {3}};
int total = 0;
for (std::vector<int> row : rows) {
  for (int value : row) {
    if (value >= 2) {
      total += value;
    }
  }
}
Turtle 亀(total, rows[0].size());`,
      ['vector']
    ),
    generation: edits('comparisonOperator'),
  },
  traceCommands: {
    title: '配列で進路を切り替えよう',
    program: program(`Turtle 亀(3, 3);
int commands[3] = {1, 0, 1};
for (int command : commands) {
  if (command == 1) {
    亀.左を向く();
  }
  亀.前に進む();
}`),
    generation: edits('comparisonOperator'),
  },
} as const;
