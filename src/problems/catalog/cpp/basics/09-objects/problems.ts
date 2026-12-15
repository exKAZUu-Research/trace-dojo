import { edits } from '../edits';
import { program } from '../program';

const point = `struct Point {
  int x;
  int y;
};`;

const adjust = `${point}

void adjust(Point& point) {
  point.y += 2;
}`;

const offset = `${point}

int offset(Point point) {
  point.x++;
  return point.x;
}`;

const passing = `${point}

int preview(Point point) {
  point.x += 2;
  return point.x;
}

void move(Point& point) {
  point.x++;
}`;

export const problems = {
  pointFields: {
    title: '構造体で座標をまとめよう',
    program: program(
      `Point start{2, 4};
Turtle 亀(start.x, start.y);`,
      [],
      point
    ),
  },
  editFields: {
    title: '構造体の中の値を変えよう',
    program: program(
      `Point goal{1, 4};
goal.x += 2;
goal.y--;
Turtle 亀(goal.x, goal.y);`,
      [],
      point
    ),
  },
  copyPoint: {
    title: 'コピーした座標を動かそう',
    program: program(
      `Point start{2, 4};
Point goal = start;
goal.x += 2;
Turtle 亀(start.x, goal.x);`,
      [],
      point
    ),
  },
  sharedPoint: {
    title: '別名で座標を更新しよう',
    program: program(
      `Point start{1, 3};
Point& current = start;
current.y++;
Turtle 亀(start.x, start.y);`,
      [],
      point
    ),
  },
  passPoint: {
    title: '値渡しと参照渡しを比べよう',
    program: program(
      `Point start{1, 2};
int x = preview(start);
move(start);
Turtle 亀(x, start.x);`,
      [],
      passing
    ),
  },
  pointRead: {
    title: '構造体の値を使おう',
    program: program(
      `Point position{3, 1};
int y = position.x;
Turtle 亀(2, y);`,
      [],
      point
    ),
    generation: edits('member'),
  },
  pointChange: {
    title: '座標の更新を追おう',
    program: program(
      `Point goal{3, 4};
goal.x -= 2;
Turtle 亀(goal.x, goal.y);`,
      [],
      point
    ),
    generation: edits('assignmentOperator'),
  },
  pointCopy: {
    title: '二つの座標の関係を考えよう',
    program: program(
      `Point first{3, 2};
Point next = first;
next.y++;
Turtle 亀(first.y, next.y);`,
      [],
      point
    ),
    generation: edits('assignment'),
  },
  pointAlias: {
    title: '二つの名前で値を追おう',
    program: program(
      `Point position{3, 1};
Point& target = position;
target.x--;
Turtle 亀(position.x, target.y);`,
      [],
      point
    ),
    generation: edits('assignment'),
  },
  pointFunction: {
    title: '関数を通して座標を動かそう',
    program: program(
      `Point position{1, 2};
adjust(position);
Turtle 亀(position.x, position.y);`,
      [],
      adjust
    ),
    generation: edits('assignment'),
  },
  pointMembers: {
    title: '構造体の二つの値を取り出そう',
    program: program(
      `Point first{1, 2};
Point next{3, 4};
Turtle 亀(first.y, next.x);`,
      [],
      point
    ),
    generation: edits('member'),
  },
  pointUpdate: {
    title: '構造体の値の変化を確かめよう',
    program: program(
      `Point position{4, 1};
position.x--;
Turtle 亀(position.x, position.y);`,
      [],
      point
    ),
    generation: edits('updateOperator'),
  },
  pointSharing: {
    title: '変更が届く範囲を確かめよう',
    program: program(
      `Point origin{2, 3};
Point& current = origin;
current.y += 2;
Turtle 亀(origin.y, current.x);`,
      [],
      point
    ),
    generation: edits('assignment'),
  },
  pointIndependence: {
    title: '二つの地点を比べよう',
    program: program(
      `Point goal{2, 4};
Point mark = goal;
goal.x++;
Turtle 亀(goal.x, mark.x);`,
      [],
      point
    ),
    generation: edits('assignment'),
  },
  pointParameter: {
    title: '関数の内外の値を比べよう',
    program: program(
      `Point origin{2, 5};
int x = offset(origin);
Turtle 亀(x, origin.x);`,
      [],
      offset
    ),
    generation: edits('assignment'),
  },
  markFields: {
    title: '地点の値で位置を決めよう',
    program: program(
      `Point mark{4, 2};
Turtle 亀(mark.y, mark.x);`,
      [],
      point
    ),
    generation: edits('member'),
  },
  cornerChange: {
    title: '地点の値を変えよう',
    program: program(
      `Point corner{3, 3};
corner.y += 1;
Turtle 亀(corner.x, corner.y);`,
      [],
      point
    ),
    generation: edits('assignmentOperator'),
  },
  markSharing: {
    title: '名前ごとの値を調べよう',
    program: program(
      `Point mark{4, 1};
Point& target = mark;
target.x -= 2;
Turtle 亀(mark.x, mark.y);`,
      [],
      point
    ),
    generation: edits('assignment'),
  },
  offsetPoint: {
    title: '関数の戻り値と元の地点を調べよう',
    program: program(
      `Point start{3, 1};
int y = offset(start);
Turtle 亀(start.x, y);`,
      [],
      offset
    ),
    generation: edits('assignment'),
  },
  pairChanges: {
    title: '二つの地点を更新しよう',
    program: program(
      `Point home{2, 2};
Point goal = home;
home.x++;
goal.y += 2;
Turtle 亀(goal.x, home.y);`,
      [],
      point
    ),
    generation: edits('assignment'),
  },
  coordinateSum: {
    title: '別の地点の値を加えよう',
    program: program(
      `Point start{1, 2};
Point delta{3, 1};
start.y += delta.x;
Turtle 亀(start.x, start.y);`,
      [],
      point
    ),
    generation: edits('member'),
  },
  repeatAdjustment: {
    title: '同じ地点を関数に渡そう',
    program: program(
      `Point stop{4, 1};
adjust(stop);
adjust(stop);
Turtle 亀(stop.y, stop.x);`,
      [],
      adjust
    ),
    generation: edits('assignment'),
  },
  linkedUpdates: {
    title: '複数の名前で更新を追おう',
    program: program(
      `Point start{2, 1};
Point& current = start;
current.y++;
Point next = current;
current.y += 2;
Turtle 亀(start.y, next.y);`,
      [],
      point
    ),
    generation: edits('assignment'),
  },
  recordChanges: {
    title: '関数を呼ぶ前後の値を記録しよう',
    program: program(
      `Point mark{2, 1};
Point before = mark;
adjust(mark);
mark.y++;
Turtle 亀(before.y, mark.y);`,
      [],
      adjust
    ),
    generation: edits('assignment'),
  },
  moveFromPoint: {
    title: '地点の変化に応じて進もう',
    program: program(
      `Point origin{1, 2};
Point next = origin;
next.x++;
Turtle 亀(origin.x, origin.y);
if (origin.x == next.x) {
  亀.右を向く();
}
亀.前に進む();`,
      [],
      point
    ),
    generation: edits('assignment'),
  },
} as const;
