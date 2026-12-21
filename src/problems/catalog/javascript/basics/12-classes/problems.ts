const construction = [{ selector: 'construction' }] as const;
const members = [{ selector: 'member' }] as const;
const calls = [{ selector: 'call' }] as const;
const modifiers = [{ selector: 'modifier' }] as const;
const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const updates = [{ selector: 'assignmentOperator' }] as const;
const receivers = { fillInBlank: calls, bugFix: calls };
const calculations = { fillInBlank: members, bugFix: arithmetic };

export const problems = {
  classPoint: {
    title: 'クラスからインスタンスを作ろう',
    program: `class Point {
  x = 2;
  y = 3;
}
const point = new Point();
const 亀 = new Turtle(point.x, point.y);`,
  },
  classPosition: {
    title: 'コンストラクタで初期値を渡そう',
    program: `class Point {
  constructor(x, y) {
    this.x = x;
    this.y = y;
  }
}
const start = new Point(3, 1);
const 亀 = new Turtle(start.x, start.y);`,
  },
  classCounters: {
    title: 'インスタンスごとに亀を動かそう',
    program: `class Walker {
  constructor(x) {
    this.turtle = new Turtle(x, 1);
  }
  step() {
    this.turtle.前に進む();
  }
}
const first = new Walker(1);
const second = new Walker(3);
first.step();
second.step();
first.step();`,
  },
  classDistance: {
    title: 'メソッドを通して非公開の値を扱おう',
    program: `class Distance {
  #steps;
  constructor(start) {
    this.#steps = start;
  }
  advance() {
    this.#steps++;
  }
  read() {
    return this.#steps;
  }
}
const path = new Distance(2);
path.advance();
const x = path.read();
const 亀 = new Turtle(x, 1);`,
  },
  classNumbers: {
    title: 'クラス全体と個別の値を比べよう',
    program: `class Ticket {
  static count = 0;
  constructor() {
    Ticket.count++;
    this.number = Ticket.count;
  }
}
const first = new Ticket();
const second = new Ticket();
const issued = Ticket.count;
const 亀 = new Turtle(first.number, issued);`,
  },
  classCreate: {
    generation: { fillInBlank: construction },
    title: 'インスタンスの情報を読もう',
    program: `class Tile {
  width = 4;
  height = 2;
}
const tile = new Tile();
const 亀 = new Turtle(tile.width, tile.height);`,
  },
  classInitial: {
    generation: { fillInBlank: members },
    title: 'インスタンスに亀を持たせよう',
    program: `class Walker {
  constructor(turtle) {
    this.turtle = turtle;
  }
  turnAndStep() {
    this.turtle.右を向く();
    this.turtle.前に進む();
  }
}
const walker = new Walker(new Turtle(2, 2));
walker.turnAndStep();`,
  },
  classRead: {
    generation: { fillInBlank: calls },
    title: '二つのインスタンスから値を取り出そう',
    program: `class Ruler {
  constructor(length) {
    this.length = length;
  }
  read() {
    return this.length;
  }
}
const short = new Ruler(2);
const long = new Ruler(5);
const 亀 = new Turtle(short.read(), long.read());`,
  },
  classDeposit: {
    generation: { fillInBlank: updates },
    title: '非公開の残高の変化を追おう',
    program: `class Wallet {
  #balance = 3;
  deposit(amount) {
    this.#balance += amount;
  }
  balance() {
    return this.#balance;
  }
}
const wallet = new Wallet();
wallet.deposit(2);
const x = wallet.balance();
const 亀 = new Turtle(x, 2);`,
  },
  classCount: {
    generation: { fillInBlank: modifiers },
    title: '作成した個数を数えよう',
    program: `class Card {
  static count = 0;
  constructor() {
    Card.count++;
  }
}
new Card();
new Card();
const cards = Card.count;
const 亀 = new Turtle(cards, 3);`,
  },
  classShape: {
    generation: { bugFix: construction },
    title: '出発地点と進む方向を確かめよう',
    program: `class Walker {
  constructor(x, y) {
    this.turtle = new Turtle(x, y);
  }
  stepEast() {
    this.turtle.右を向く();
    this.turtle.前に進む();
  }
}
const walker = new Walker(1, 4);
walker.stepEast();`,
  },
  classIncrement: {
    generation: { bugFix: arithmetic },
    title: 'メソッドによる移動を調べよう',
    program: `class Marker {
  x = 3;
  slide(distance) {
    this.x = this.x + distance;
  }
}
const marker = new Marker();
marker.slide(2);
const 亀 = new Turtle(marker.x, 1);`,
  },
  classLevels: {
    generation: { bugFix: calls },
    title: 'メソッドを呼ぶ相手を確かめよう',
    program: `class Gauge {
  level = 1;
  raise() {
    this.level++;
  }
}
const left = new Gauge();
const right = new Gauge();
left.raise();
right.raise();
left.raise();
const 亀 = new Turtle(left.level, right.level);`,
  },
  classRemaining: {
    generation: { bugFix: arithmetic },
    title: '非公開の値を使って残りを求めよう',
    program: `class Box {
  #limit = 4;
  space(used) {
    return this.#limit - used;
  }
}
const box = new Box();
const remaining = box.space(2);
const 亀 = new Turtle(2, remaining);`,
  },
  classCombined: {
    generation: { bugFix: arithmetic },
    title: '共有する合計を調べよう',
    program: `class Team {
  static total = 0;
  constructor(points) {
    this.points = points;
    Team.total = Team.total + points;
  }
}
const red = new Team(2);
const blue = new Team(3);
const total = Team.total;
const 亀 = new Turtle(red.points, total);`,
  },
  classTile: {
    generation: { fillInBlank: construction, bugFix: construction },
    title: '区画の大きさを指定しよう',
    program: `class Plot {
  constructor(width, depth) {
    this.width = width;
    this.depth = depth;
  }
}
const garden = new Plot(4, 3);
const 亀 = new Turtle(garden.width, garden.depth);`,
  },
  classOffset: {
    generation: calculations,
    title: '目印からの距離を計算しよう',
    program: `class Marker {
  origin = 2;
  position(offset) {
    return this.origin + offset;
  }
}
const marker = new Marker();
const y = marker.position(1);
const 亀 = new Turtle(3, y);`,
  },
  classTwoRods: {
    generation: receivers,
    title: '二本の棒の長さを比べよう',
    program: `class Rod {
  constructor(length) {
    this.length = length;
  }
  half() {
    return this.length / 2;
  }
}
const first = new Rod(4);
const second = new Rod(6);
const 亀 = new Turtle(first.half(), second.half());`,
  },
  classCounterPair: {
    generation: receivers,
    title: '二つの得点を更新しよう',
    program: `class Score {
  points = 0;
  goal() {
    this.points += 2;
  }
}
const home = new Score();
const away = new Score();
home.goal();
away.goal();
away.goal();
const 亀 = new Turtle(home.points, away.points);`,
  },
  classTickets: {
    generation: { fillInBlank: modifiers, bugFix: arithmetic },
    title: '整理券の発行順を追おう',
    program: `class Pass {
  static next = 1;
  constructor() {
    this.id = Pass.next;
    Pass.next = Pass.next + 1;
  }
}
const first = new Pass();
const second = new Pass();
const 亀 = new Turtle(second.id, first.id);`,
  },
  classBox: {
    generation: { fillInBlank: members, bugFix: construction },
    title: '箱の寸法と面積を調べよう',
    program: `class Box {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }
  area() {
    return this.width * this.height;
  }
}
const box = new Box(2, 3);
const 亀 = new Turtle(box.width, box.area());`,
  },
  classTopUp: {
    generation: { fillInBlank: arithmetic, bugFix: arithmetic },
    title: '充電と移動を追おう',
    program: `class Robot {
  #power = 1;
  constructor(turtle) {
    this.turtle = turtle;
  }
  charge(amount) {
    this.#power = this.#power + amount;
  }
  move() {
    if (this.#power > 0) {
      this.turtle.前に進む();
      this.#power--;
    }
  }
}
const robot = new Robot(new Turtle(2, 2));
robot.move();
robot.charge(2);
robot.move();`,
  },
  classSale: {
    generation: { fillInBlank: modifiers, bugFix: construction },
    title: '品物の値段と合計を確かめよう',
    program: `class Sale {
  static total = 0;
  constructor(price, count) {
    this.price = price;
    Sale.total += price * count;
  }
}
const sale = new Sale(1, 3);
const extra = new Sale(2, 1);
const 亀 = new Turtle(sale.price + extra.price, Sale.total);`,
  },
  classPool: {
    generation: { fillInBlank: updates, bugFix: calls },
    title: '共有の残数と手元の枚数を追おう',
    program: `class Player {
  static pool = 5;
  #cards = 0;
  draw() {
    Player.pool--;
    this.#cards += 1;
  }
  hand() {
    return this.#cards;
  }
}
const first = new Player();
const second = new Player();
first.draw();
second.draw();
first.draw();
const 亀 = new Turtle(first.hand(), Player.pool);`,
  },
  classRelay: {
    generation: { fillInBlank: members, bugFix: construction },
    title: '同じ亀を別の変数から動かそう',
    program: `class Walker {
  constructor(x, y) {
    this.turtle = new Turtle(x, y);
  }
  step() {
    this.turtle.前に進む();
  }
  turn() {
    this.turtle.右を向く();
  }
}
const first = new Walker(1, 3);
const leader = first;
first.step();
leader.turn();
first.step();`,
  },
} as const;
