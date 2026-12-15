import { edits } from '../edits';
import { program } from '../program';

export const problems = {
  movementFlag: {
    title: '真偽値で動きを決めよう',
    program: program(`Turtle 亀(2, 2);
bool move = true;
bool turn = false;
if (move) {
  亀.前に進む();
}
if (turn) {
  亀.右を向く();
}`),
  },
  storedComparison: {
    title: '比較の結果を使おう',
    program: program(`Turtle 亀(1, 1);
int steps = 3;
bool canMove = steps >= 1;
if (canMove) {
  亀.前に進む();
}`),
  },
  eitherPath: {
    title: '条件で進む道を選ぼう',
    program: program(`Turtle 亀(3, 3);
int x = 3;
if (x <= 3) {
  亀.右を向く();
} else {
  亀.左を向く();
}
if (x < 3) {
  亀.前に進む();
}`),
  },
  combineFlags: {
    title: '条件の組み合わせを追おう',
    program: program(`Turtle 亀(2, 2);
bool blocked = true;
bool ready = true;
if (!blocked && ready) {
  亀.前に進む();
}
if (blocked || !ready) {
  亀.右を向く();
}`),
  },
  threePaths: {
    title: '複数の道から選ぼう',
    program: program(`Turtle 亀(3, 3);
int steps = 2;
if (steps > 3) {
  亀.左を向く();
} else if (steps == 3) {
  亀.前に進む();
} else if (steps != 1) {
  亀.右を向く();
} else {
  亀.後に戻る();
}`),
  },
  boolTurn: {
    title: '向きを変える条件を考えよう',
    program: program(`Turtle 亀(1, 2);
bool turn = false;
if (turn) {
  亀.右を向く();
}
亀.前に進む();`),
    generation: edits('literal'),
  },
  atLimit: {
    title: '範囲の端を調べよう',
    program: program(`Turtle 亀(2, 3);
int steps = 3;
bool inRange = steps <= 3;
if (inRange) {
  亀.前に進む();
}`),
    generation: edits('comparisonOperator'),
  },
  chooseByCount: {
    title: '数を比べて進もう',
    program: program(`Turtle 亀(2, 2);
int count = 2;
if (count == 2) {
  亀.左を向く();
} else {
  亀.右を向く();
}`),
    generation: edits('comparisonOperator'),
  },
  gateFlags: {
    title: '二つの条件を考えよう',
    program: program(`Turtle 亀(2, 2);
bool open = true;
bool ready = false;
if (open && ready) {
  亀.前に進む();
}`),
    generation: edits('logicalOperator'),
  },
  chooseLane: {
    title: '条件を順番に調べよう',
    program: program(`Turtle 亀(2, 1);
int lane = 2;
if (lane < 2) {
  亀.左を向く();
} else if (lane == 2) {
  亀.前に進む();
} else {
  亀.右を向く();
}`),
    generation: edits('comparisonOperator'),
  },
  boolGo: {
    title: '真偽値と動きを確かめよう',
    program: program(`Turtle 亀(1, 1);
bool ready = true;
if (ready) {
  亀.前に進む();
}
亀.右を向く();`),
    generation: edits('literal'),
  },
  checkLimit: {
    title: '比較で決まる動きを追おう',
    program: program(`Turtle 亀(1, 1);
int height = 3;
bool tall = height >= 3;
if (tall) {
  亀.右を向く();
}`),
    generation: edits('comparisonOperator'),
  },
  checkTurn: {
    title: '分岐の前後を確かめよう',
    program: program(`Turtle 亀(3, 2);
int sign = 1;
if (sign != 1) {
  亀.後に戻る();
} else {
  亀.前に進む();
}`),
    generation: edits('comparisonOperator'),
  },
  checkTogether: {
    title: '条件の組み合わせを調べよう',
    program: program(`Turtle 亀(3, 2);
bool ready = true;
bool closed = true;
if (ready || !closed) {
  亀.左を向く();
}`),
    generation: edits('logicalOperator'),
  },
  checkOrder: {
    title: '道を選ぶ順番を確かめよう',
    program: program(`Turtle 亀(3, 3);
int score = 4;
if (score > 4) {
  亀.前に進む();
} else if (score >= 2) {
  亀.後に戻る();
} else {
  亀.左を向く();
}`),
    generation: edits('comparisonOperator'),
  },
  goFlag: {
    title: '進む条件を調べよう',
    program: program(`Turtle 亀(2, 3);
bool reverse = true;
if (reverse) {
  亀.後に戻る();
}`),
    generation: edits('literal'),
  },
  sameSize: {
    title: '二つの値を比べよう',
    program: program(`Turtle 亀(2, 2);
int x = 3;
int y = 3;
if (x == y) {
  亀.前に進む();
}`),
    generation: edits('comparisonOperator'),
  },
  twoSignals: {
    title: '二つの合図を見よう',
    program: program(`Turtle 亀(1, 2);
bool open = false;
bool ready = true;
if (open || ready) {
  亀.右を向く();
}`),
    generation: edits('logicalOperator'),
  },
  stepLimit: {
    title: '変化した値を比べよう',
    program: program(`int x = 1;
x++;
if (x < 2) {
  x += 2;
}
Turtle 亀(x, 1);`),
    generation: edits('comparisonOperator'),
  },
  wordBranch: {
    title: '文字列の長さで道を選ぼう',
    program: program(
      `std::string word = "go";
Turtle 亀(3, 3);
if (word.size() <= 2) {
  亀.前に進む();
} else {
  亀.後に戻る();
}`,
      ['string']
    ),
    generation: edits('comparisonOperator'),
  },
  readyFlags: {
    title: '否定した条件を組み合わせよう',
    program: program(`bool busy = false;
bool closed = true;
Turtle 亀(1, 1);
if (!busy && !closed) {
  亀.左を向く();
}
亀.前に進む();`),
    generation: edits('logicalOperator'),
  },
  stepChoice: {
    title: '条件に応じて値を変えよう',
    program: program(`int x = 3;
int y = 2;
if (x > y + 1) {
  y++;
} else {
  x--;
}
Turtle 亀(x, y);`),
    generation: edits('comparisonOperator'),
  },
  branchUpdate: {
    title: '分岐の後の値を調べよう',
    program: program(`int x = 2;
int y = 2;
if (x >= y) {
  x++;
}
if (x > y) {
  y += 2;
}
Turtle 亀(x, y);`),
    generation: edits('comparisonOperator'),
  },
  branchSequence: {
    title: '順番に向きを決めよう',
    program: program(`Turtle 亀(3, 3);
bool turn = true;
if (turn) {
  亀.左を向く();
}
亀.前に進む();
turn = !turn;
if (turn) {
  亀.右を向く();
}
亀.前に進む();`),
    generation: edits('literal'),
  },
  branchInside: {
    title: '分岐の中で条件を調べよう',
    program: program(`int x = 2;
int y = 3;
if (x <= 2) {
  y--;
  if (y == x) {
    x += 2;
  }
}
Turtle 亀(x, y);`),
    generation: edits('comparisonOperator'),
  },
} as const;
