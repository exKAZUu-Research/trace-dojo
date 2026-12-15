import { edits } from '../edits';
import { program } from '../program';

const turn = `struct Gate {
  Turtle& turtle;

  ~Gate() {
    turtle.右を向く();
  }
};`;

const step = `struct Checkpoint {
  Turtle& turtle;

  ~Checkpoint() {
    turtle.前に進む();
  }
};`;

const actions = `${turn}

${step}`;

const heading = `class Sideways {
private:
  Turtle& turtle;

public:
  Sideways(Turtle& target) : turtle(target) {
    turtle.右を向く();
  }

  ~Sideways() {
    turtle.左を向く();
  }
};`;

const detour = `${heading}

void detour(Turtle& turtle) {
  Sideways side(turtle);
  turtle.前に進む();
}`;

const distance = `struct Adjustment {
  int& value;
  int amount;

  ~Adjustment() {
    value += amount;
  }
};`;

const temporary = `class Offset {
private:
  int& value;
  int amount;

public:
  Offset(int& target, int delta) : value(target), amount(delta) {
    value += amount;
  }

  ~Offset() {
    value -= amount;
  }
};`;

const track = `struct Visit {
  int& active;

  Visit(int& count) : active(count) {
    active++;
  }

  ~Visit() {
    active--;
  }
};`;

export const problems = {
  blockExit: {
    title: 'ブロックの終わりで起きる変化を追おう',
    program: program(
      `Turtle 亀(2, 2);
{
  Gate gate{亀};
  亀.前に進む();
}
亀.前に進む();`,
      [],
      turn
    ),
  },
  restoreHeading: {
    title: 'スコープの間だけ向きを変えよう',
    program: program(
      `Turtle 亀(3, 3);
{
  Sideways side(亀);
  亀.前に進む();
}
亀.前に進む();`,
      [],
      heading
    ),
  },
  functionExit: {
    title: '関数から戻るときの向きを追おう',
    program: program(
      `Turtle 亀(2, 3);
detour(亀);
亀.後に戻る();`,
      [],
      detour
    ),
  },
  nestedExit: {
    title: '入れ子の寿命と処理順を比べよう',
    program: program(
      `Turtle 亀(3, 3);
{
  Gate outer{亀};
  {
    Checkpoint inner{亀};
  }
}`,
      [],
      actions
    ),
  },
  loopExit: {
    title: '繰り返しごとの寿命を調べよう',
    program: program(
      `Turtle 亀(2, 2);
for (int i = 0; i < 2; i++) {
  Sideways side(亀);
  亀.前に進む();
}
亀.前に進む();`,
      [],
      heading
    ),
  },
  exitMotion: {
    title: 'ブロックを出るときの動きを追おう',
    program: program(
      `Turtle 亀(3, 3);
{
  Checkpoint finish{亀};
  亀.左を向く();
}`,
      [],
      step
    ),
    generation: edits('call'),
  },
  scopedCount: {
    title: '生存中の個数を調べよう',
    program: program(
      `int active = 2;
int during = 0;
{
  Visit visit(active);
  during = active;
}
Turtle 亀(during, active);`,
      [],
      track
    ),
    generation: edits('updateOperator'),
  },
  exitAmount: {
    title: '終了時に座標を調整しよう',
    program: program(
      `int x = 3;
{
  Adjustment shift{x, 2};
}
Turtle 亀(x, 1);`,
      [],
      distance
    ),
    generation: edits('assignmentOperator'),
  },
  temporaryValue: {
    title: '一時的な値と終了時の値を比べよう',
    program: program(
      `int position = 3;
int inside = 0;
{
  Offset shift(position, 1);
  inside = position;
}
Turtle 亀(inside, position);`,
      [],
      temporary
    ),
    generation: edits('assignmentOperator'),
  },
  exitOrder: {
    title: 'ブロックを抜ける順番を考えよう',
    program: program(
      `Turtle 亀(3, 3);
{
  Checkpoint outer{亀};
  {
    Gate inner{亀};
  }
}
亀.後に戻る();`,
      [],
      actions
    ),
    generation: edits('call'),
  },
  turnAtEnd: {
    title: 'スコープの前後で進路を確かめよう',
    program: program(
      `Turtle 亀(3, 3);
{
  Gate finish{亀};
  亀.後に戻る();
}
亀.前に進む();`,
      [],
      turn
    ),
    generation: edits('call'),
  },
  adjustAtEnd: {
    title: '寿命が終わった後の値を確かめよう',
    program: program(
      `int y = 2;
{
  Adjustment shift{y, 1};
  y++;
}
Turtle 亀(2, y);`,
      [],
      distance
    ),
    generation: edits('assignmentOperator'),
  },
  restoreAtExit: {
    title: 'スコープを抜けた後の値を追おう',
    program: program(
      `int x = 2;
int y = 0;
{
  Offset shift(x, 1);
  y = x;
}
Turtle 亀(x, y);`,
      [],
      temporary
    ),
    generation: edits('assignmentOperator'),
  },
  countAtExit: {
    title: '出入りによる個数の変化を追おう',
    program: program(
      `int count = 2;
int before = 0;
{
  Visit visit(count);
  before = count;
}
Turtle 亀(count, before);`,
      [],
      track
    ),
    generation: edits('updateOperator'),
  },
  returnHeading: {
    title: '関数内外の動きを確かめよう',
    program: program(
      `Turtle 亀(3, 3);
detour(亀);
亀.前に進む();`,
      [],
      detour
    ),
    generation: edits('call'),
  },
  leaveBlock: {
    title: 'ブロックを出た後の向きを調べよう',
    program: program(
      `Turtle 亀(3, 3);
{
  Gate finish{亀};
}
亀.後に戻る();`,
      [],
      turn
    ),
    generation: edits('call'),
  },
  exitStep: {
    title: '破棄されたときの位置を調べよう',
    program: program(
      `Turtle 亀(2, 3);
{
  Checkpoint finish{亀};
}`,
      [],
      step
    ),
    generation: edits('call'),
  },
  finishValue: {
    title: '終了時に値を受け取ろう',
    program: program(
      `int height = 3;
{
  Adjustment change{height, 1};
}
Turtle 亀(1, height);`,
      [],
      distance
    ),
    generation: edits('assignmentOperator'),
  },
  repeatBlock: {
    title: '二つのブロックの影響を比べよう',
    program: program(
      `Turtle 亀(3, 3);
{
  Gate first{亀};
}
{
  Checkpoint second{亀};
}`,
      [],
      actions
    ),
    generation: edits('call'),
  },
  insideOutside: {
    title: 'ブロック内外の位置を比べよう',
    program: program(
      `int level = 3;
int during = 0;
{
  Offset shift(level, 1);
  during = level;
  level++;
}
Turtle 亀(level, during);`,
      [],
      temporary
    ),
    generation: edits('assignmentOperator'),
  },
  returnTurn: {
    title: '関数の前後で進路を変えよう',
    program: program(
      `Turtle 亀(3, 3);
亀.左を向く();
detour(亀);
亀.前に進む();`,
      [],
      detour
    ),
    generation: edits('call'),
  },
  recordLifetime: {
    title: '寿命の重なりを追おう',
    program: program(
      `int count = 2;
Visit outer(count);
int peak = 0;
{
  Visit inner(count);
  peak = count;
}
Turtle 亀(peak, count);`,
      [],
      track
    ),
    generation: edits('updateOperator'),
  },
  nestedTurns: {
    title: '入れ子のスコープで向きを追おう',
    program: program(
      `Turtle 亀(3, 3);
{
  Sideways outer(亀);
  {
    Sideways inner(亀);
    亀.前に進む();
  }
  亀.前に進む();
}
亀.前に進む();`,
      [],
      heading
    ),
    generation: edits('call'),
  },
  repeatedCleanup: {
    title: '繰り返しの境目で向きを変えよう',
    program: program(
      `Turtle 亀(3, 3);
for (int i = 0; i < 2; i++) {
  Gate gate{亀};
  亀.前に進む();
}
亀.前に進む();`,
      [],
      turn
    ),
    generation: edits('call'),
  },
  pendingChanges: {
    title: '二つの調整のタイミングを追おう',
    program: program(
      `int x = 3;
int y = 0;
{
  Adjustment outer{x, 2};
  {
    Adjustment inner{x, 1};
  }
  y = x;
}
Turtle 亀(x, y);`,
      [],
      distance
    ),
    generation: edits('assignmentOperator'),
  },
} as const;
