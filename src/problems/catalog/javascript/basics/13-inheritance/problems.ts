const construction = [{ selector: 'construction' }] as const;
const members = [{ selector: 'member' }] as const;
const calls = [{ selector: 'call' }] as const;
const modifiers = [{ selector: 'modifier' }] as const;
const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const receivers = { fillInBlank: calls, bugFix: calls };
const calculations = { fillInBlank: members, bugFix: arithmetic };

export const problems = {
  inheritMethod: {
    title: '親クラスのメソッドを使おう',
    program: `class Counter {
  value = 1;
  advance() {
    this.value++;
  }
}
class StepCounter extends Counter {
  walk() {
    this.advance();
    this.advance();
  }
}
const steps = new StepCounter();
steps.walk();
const 亀 = new Turtle(steps.value, 1);`,
  },
  inheritSetup: {
    title: '親と子で初期値を設定しよう',
    program: `class Seat {
  constructor(row) {
    this.row = row;
  }
}
class ReservedSeat extends Seat {
  constructor(number, row) {
    super(row);
    this.number = number;
  }
}
const seat = new ReservedSeat(4, 2);
const 亀 = new Turtle(seat.number, seat.row);`,
  },
  inheritOverride: {
    title: '親の処理を使ってメソッドを上書きしよう',
    program: `class Move {
  steps() {
    return 2;
  }
}
class Jump extends Move {
  steps() {
    const base = super.steps();
    return base + 1;
  }
}
const jump = new Jump();
const distance = jump.steps();
const 亀 = new Turtle(1, distance);`,
  },
  inheritPolymorphism: {
    title: '同じ呼び出しで処理が変わる仕組みを知ろう',
    program: `class Move {
  steps() {
    return 1;
  }
}
class Jump extends Move {
  steps() {
    return 3;
  }
}
function distance(move) {
  const count = move.steps();
  return count;
}
const move = new Move();
const jump = new Jump();
const x = distance(move);
const y = distance(jump);
const 亀 = new Turtle(x, y);`,
  },
  inheritPrototype: {
    title: 'プロトタイプの値と自分の値を比べよう',
    program: `class Walk {}
Walk.prototype.steps = 2;
const first = new Walk();
const second = new Walk();
const before = first.steps;
first.steps = before + 2;
Walk.prototype.steps = 3;
const 亀 = new Turtle(first.steps, second.steps);`,
  },
  inheritLink: {
    generation: { fillInBlank: modifiers },
    title: 'クラス同士の関係を確かめよう',
    program: `class Marker {
  x = 2;
}
class Flag extends Marker {
  y = 5;
}
const flag = new Flag();
const 亀 = new Turtle(flag.x, flag.y);`,
  },
  inheritParent: {
    generation: { fillInBlank: members },
    title: '親のコンストラクタに値を渡そう',
    program: `class Trip {
  constructor(steps) {
    this.steps = steps;
  }
}
class RoundTrip extends Trip {
  constructor(oneWay) {
    super(oneWay * 2);
  }
}
const trip = new RoundTrip(2);
const 亀 = new Turtle(trip.steps, 2);`,
  },
  inheritStep: {
    generation: { fillInBlank: members },
    title: '上書きしたメソッドから元の処理を呼ぼう',
    program: `class Move {
  length() {
    return 3;
  }
}
class ShortMove extends Move {
  length() {
    return super.length() - 1;
  }
}
const move = new ShortMove();
const 亀 = new Turtle(move.length(), 3);`,
  },
  inheritChoice: {
    generation: { fillInBlank: calls },
    title: '二つの実装を使い分けよう',
    program: `class DrawingTool {
  width() {
    return 2;
  }
}
class Brush extends DrawingTool {
  width() {
    return 5;
  }
}
const tool = new DrawingTool();
const brush = new Brush();
const 亀 = new Turtle(brush.width(), tool.width());`,
  },
  inheritDefault: {
    generation: { fillInBlank: members },
    title: '二つのインスタンスで初期値を共有しよう',
    program: `class Tile {}
Tile.prototype.width = 4;
const first = new Tile();
const second = new Tile();
const 亀 = new Turtle(first.width, second.width);`,
  },
  inheritMove: {
    generation: { bugFix: arithmetic },
    title: '引き継いだ移動量を調べよう',
    program: `class Marker {
  x = 2;
  shift(amount) {
    this.x = this.x + amount;
  }
}
class Pin extends Marker {
  y = 1;
}
const pin = new Pin();
pin.shift(2);
const 亀 = new Turtle(pin.x, pin.y);`,
  },
  inheritDimensions: {
    generation: { bugFix: construction },
    title: '親と子に渡す値を確かめよう',
    program: `class Sign {
  constructor(width) {
    this.width = width;
  }
}
class Billboard extends Sign {
  constructor(width, height) {
    super(width);
    this.height = height;
  }
}
const sign = new Billboard(2, 5);
const 亀 = new Turtle(sign.width, sign.height);`,
  },
  inheritCalculation: {
    generation: { bugFix: arithmetic },
    title: '親の値を使う計算を調べよう',
    program: `class Pass {
  cost() {
    return 4;
  }
}
class ChildPass extends Pass {
  cost() {
    return super.cost() / 2;
  }
}
const child = new ChildPass();
const 亀 = new Turtle(2, child.cost());`,
  },
  inheritReading: {
    generation: { bugFix: calls },
    title: '呼び出す側と実行される処理を追おう',
    program: `class Wheel {
  turns() {
    return 2;
  }
}
class FastWheel extends Wheel {
  turns() {
    return super.turns() * 2;
  }
}
const wheel = new Wheel();
const fast = new FastWheel();
const x = wheel.turns();
const y = fast.turns();
const 亀 = new Turtle(x, y);`,
  },
  inheritOwn: {
    generation: { bugFix: arithmetic },
    title: '共有する長さと個別の長さを調べよう',
    program: `class Rope {}
Rope.prototype.length = 4;
const first = new Rope();
const second = new Rope();
first.length = first.length - 1;
const 亀 = new Turtle(first.length, second.length);`,
  },
  inheritMark: {
    generation: { fillInBlank: modifiers, bugFix: arithmetic },
    title: '引き継いだ位置から移動しよう',
    program: `class Marker {
  x = 1;
  y = 2;
}
class Cursor extends Marker {
  right() {
    this.x = this.x + 2;
  }
}
const cursor = new Cursor();
cursor.right();
const 亀 = new Turtle(cursor.x, cursor.y);`,
  },
  inheritLabel: {
    generation: { fillInBlank: construction, bugFix: construction },
    title: 'ラベルの位置を設定しよう',
    program: `class Label {
  constructor(row) {
    this.row = row;
  }
}
class GridLabel extends Label {
  constructor(row, column) {
    super(row);
    this.column = column;
  }
}
const label = new GridLabel(1, 3);
const 亀 = new Turtle(label.column, label.row);`,
  },
  inheritBonus: {
    generation: calculations,
    title: '基本点と加点を組み合わせよう',
    program: `class Score {
  points() {
    return 3;
  }
}
class BonusScore extends Score {
  points() {
    return super.points() + 2;
  }
}
const score = new BonusScore();
const 亀 = new Turtle(score.points(), 1);`,
  },
  inheritScale: {
    generation: { fillInBlank: modifiers, bugFix: construction },
    title: '親の初期値と倍率を組み合わせよう',
    program: `class Ruler {
  constructor(unit) {
    this.unit = unit;
  }
}
class FoldingRuler extends Ruler {
  constructor(unit, count) {
    super(unit);
    this.length = unit * count;
  }
}
const ruler = new FoldingRuler(3, 2);
const 亀 = new Turtle(ruler.unit, ruler.length);`,
  },
  inheritRace: {
    generation: receivers,
    title: '二人の進み方を比べよう',
    program: `class Runner {
  x = 0;
  run() {
    this.x++;
  }
}
class Sprinter extends Runner {
  run() {
    this.x += 2;
  }
}
const runner = new Runner();
const sprinter = new Sprinter();
runner.run();
sprinter.run();
runner.run();
const 亀 = new Turtle(runner.x, sprinter.x);`,
  },
  inheritDefaults: {
    generation: { fillInBlank: [{ selector: 'assignmentOperator' }], bugFix: arithmetic },
    title: '途中で変わる基準値を追おう',
    program: `class Gauge {}
Gauge.prototype.level = 1;
const gauge = new Gauge();
const start = gauge.level;
Gauge.prototype.level += 2;
const change = gauge.level - start;
const 亀 = new Turtle(start, change);`,
  },
  inheritScore: {
    generation: receivers,
    title: '共有する基準値と上書きした処理を使おう',
    program: `class Score {
  read() {
    return this.base;
  }
}
class DoubleScore extends Score {
  read() {
    return super.read() * 2;
  }
}
Score.prototype.base = 2;
const single = new Score();
const double = new DoubleScore();
const 亀 = new Turtle(single.read(), double.read());`,
  },
  inheritPair: {
    generation: receivers,
    title: '二種類の移動を関数に渡そう',
    program: `class Move {
  steps() {
    return 1;
  }
}
class Slide extends Move {
  steps() {
    return 3;
  }
}
function place(horizontal, vertical) {
  const x = horizontal.steps();
  const y = vertical.steps();
  return new Turtle(x, y);
}
const move = new Move();
const slide = new Slide();
const 亀 = place(move, slide);`,
  },
  inheritChain: {
    generation: calculations,
    title: '二段階で引き継いだ処理を追おう',
    program: `class Ticket {
  price() {
    return 2;
  }
}
class ExpressTicket extends Ticket {
  price() {
    const base = super.price();
    return base + 1;
  }
}
class ReservedExpressTicket extends ExpressTicket {
  price() {
    const express = super.price();
    return express + 2;
  }
}
const ticket = new ReservedExpressTicket();
const 亀 = new Turtle(ticket.price(), 2);`,
  },
  inheritShared: {
    generation: { fillInBlank: members, bugFix: calls },
    title: '個別の設定と親の既定値を追おう',
    program: `class Brush {
  size() {
    return this.width;
  }
}
class WideBrush extends Brush {
  size() {
    return super.size() + 1;
  }
}
Brush.prototype.width = 2;
const small = new Brush();
const wide = new WideBrush();
small.width = small.width - 1;
const 亀 = new Turtle(small.size(), wide.size());`,
  },
} as const;
