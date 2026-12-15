import { edits } from '../edits';
import { program } from '../program';

const basic = `class Counter {
public:
  int value = 2;

  void change() {
    value++;
  }
};

class StepCounter : public Counter {};`;

const doubleStep = `class Counter {
public:
  int value = 2;

  void change() {
    value++;
  }
};

class StepCounter : public Counter {
public:
  void walk() {
    change();
    change();
  }
};`;

const stride = `class Route {
public:
  virtual int distance() {
    return 3;
  }
};

class Trail : public Route {
public:
  int distance() override {
    return Route::distance() + 1;
  }
};`;

const directions = `class Action {
public:
  virtual void run(Turtle& turtle) = 0;
};

class TrailAction : public Action {
public:
  void run(Turtle& turtle) override {
    turtle.前に進む();
  }
};

class GateAction : public Action {
public:
  void run(Turtle& turtle) override {
    turtle.右を向く();
  }
};

void apply(Action& action, Turtle& turtle) {
  action.run(turtle);
}`;

const points = `class Position {
public:
  int x = 2;
  int y = 3;
};

class Marker : public Position {
public:
  void move() {
    x++;
    y--;
  }
};`;

const routes = `class Route {
public:
  virtual int distance() = 0;
};

class Path : public Route {
public:
  int distance() override {
    return 2;
  }
};

class Trail : public Route {
public:
  int distance() override {
    return 4;
  }
};`;

export const problems = {
  inheritFields: {
    title: '基底クラスの操作を使おう',
    program: program(
      `StepCounter steps;
steps.change();
Turtle 亀(steps.value, 1);`,
      [],
      basic
    ),
  },
  inheritMethod: {
    title: '継承した操作を組み合わせよう',
    program: program(
      `StepCounter steps;
steps.walk();
Turtle 亀(1, steps.value);`,
      [],
      doubleStep
    ),
  },
  overrideDistance: {
    title: 'メソッドの動きを上書きしよう',
    program: program(
      `Route route;
Trail trail;
int x = route.distance();
int y = trail.distance();
Turtle 亀(x, y);`,
      [],
      stride
    ),
  },
  baseReference: {
    title: '基底クラスの参照から呼び出そう',
    program: program(
      `Trail trail;
Route& route = trail;
int distance = route.distance();
Turtle 亀(2, distance);`,
      [],
      stride
    ),
  },
  abstractStep: {
    title: '共通のインターフェースで操作を選ぼう',
    program: program(
      `Turtle 亀(3, 3);
TrailAction trailAction;
GateAction gateAction;
apply(gateAction, 亀);
apply(trailAction, 亀);`,
      [],
      directions
    ),
  },
  baseUpdate: {
    title: '引き継いだ値を更新しよう',
    program: program(
      `StepCounter steps;
steps.walk();
Turtle 亀(steps.value, 2);`,
      [],
      doubleStep
    ),
    generation: edits('updateOperator'),
  },
  inheritedFields: {
    title: '引き継いだ属性を調べよう',
    program: program(
      `Marker mark;
mark.move();
Turtle 亀(mark.x, mark.y);`,
      [],
      points
    ),
    generation: edits('member'),
  },
  overriddenValue: {
    title: '元のメソッドの結果を使おう',
    program: program(
      `Trail trail;
int x = trail.distance();
Turtle 亀(x, 3);`,
      [],
      stride
    ),
    generation: edits('arithmeticOperator'),
  },
  abstractChoice: {
    title: '参照先と処理を対応させよう',
    program: program(
      `Path path;
Trail trail;
Route& route = trail;
int x = route.distance();
Turtle 亀(x, path.distance());`,
      [],
      routes
    ),
    generation: edits('variableReference'),
  },
  abstractMovement: {
    title: '共通の操作で進路を決めよう',
    program: program(
      `Turtle 亀(3, 2);
TrailAction trailAction;
GateAction gateAction;
apply(trailAction, 亀);
apply(gateAction, 亀);`,
      [],
      directions
    ),
    generation: edits('call'),
  },
  derivedCounter: {
    title: '継承したカウンタの値を確かめよう',
    program: program(
      `StepCounter first;
StepCounter second;
second.change();
Turtle 亀(first.value, second.value);`,
      [],
      basic
    ),
    generation: edits('variableReference'),
  },
  derivedPosition: {
    title: '派生クラスの位置を追おう',
    program: program(
      `Marker start;
Marker goal;
goal.move();
Turtle 亀(start.y, goal.y);`,
      [],
      points
    ),
    generation: edits('member'),
  },
  overrideCall: {
    title: '上書きした処理を確かめよう',
    program: program(
      `Trail trail;
Route& route = trail;
int y = route.distance();
Turtle 亀(1, y);`,
      [],
      stride
    ),
    generation: edits('arithmeticOperator'),
  },
  routeChoice: {
    title: '参照先ごとの距離を比べよう',
    program: program(
      `Path path;
Trail trail;
Route& route = path;
Turtle 亀(trail.distance(), route.distance());`,
      [],
      routes
    ),
    generation: edits('variableReference'),
  },
  actionOrder: {
    title: '操作の組み合わせを確かめよう',
    program: program(
      `Turtle 亀(3, 3);
TrailAction trailAction;
GateAction gateAction;
apply(trailAction, 亀);
apply(gateAction, 亀);
apply(trailAction, 亀);`,
      [],
      directions
    ),
    generation: edits('call'),
  },
  sharedCounter: {
    title: '引き継いだ値を読み取ろう',
    program: program(
      `StepCounter count;
count.change();
Turtle 亀(2, count.value);`,
      [],
      basic
    ),
    generation: edits('updateOperator'),
  },
  inheritedPosition: {
    title: '引き継いだ座標を読み取ろう',
    program: program(
      `Marker mark;
Turtle 亀(mark.y, mark.x);`,
      [],
      points
    ),
    generation: edits('member'),
  },
  shortRoute: {
    title: '上書きした距離を求めよう',
    program: program(
      `Trail trail;
Turtle 亀(3, trail.distance());`,
      [],
      stride
    ),
    generation: edits('arithmeticOperator'),
  },
  counterChoices: {
    title: 'インスタンスごとの変化を比べよう',
    program: program(
      `StepCounter left;
StepCounter right;
left.walk();
right.change();
Turtle 亀(left.value, right.value);`,
      [],
      doubleStep
    ),
    generation: edits('variableReference'),
  },
  markerChoice: {
    title: '移動する地点を選ぼう',
    program: program(
      `Marker home;
Marker stop;
home.move();
Turtle 亀(home.x, stop.y);`,
      [],
      points
    ),
    generation: edits('variableReference'),
  },
  routeSum: {
    title: '二種類の距離を組み合わせよう',
    program: program(
      `Path path;
Trail trail;
Route& active = trail;
int total = path.distance() + active.distance();
Turtle 亀(total, path.distance());`,
      [],
      routes
    ),
    generation: edits('variableReference'),
  },
  actionRepeat: {
    title: '共通の呼び出しを繰り返そう',
    program: program(
      `Turtle 亀(3, 3);
TrailAction trailAction;
GateAction gateAction;
apply(gateAction, 亀);
apply(trailAction, 亀);
apply(trailAction, 亀);`,
      [],
      directions
    ),
    generation: edits('call'),
  },
  markerHistory: {
    title: '派生クラスの変化を記録しよう',
    program: program(
      `Marker mark;
mark.move();
int before = mark.y;
mark.move();
Turtle 亀(mark.x, before);`,
      [],
      points
    ),
    generation: edits('member'),
  },
  compareRoute: {
    title: '距離で進路を変えよう',
    program: program(
      `Path path;
Trail trail;
Route& active = path;
Turtle 亀(3, 3);
if (active.distance() < trail.distance()) {
  亀.右を向く();
}
亀.前に進む();`,
      [],
      routes
    ),
    generation: edits('variableReference'),
  },
  actionSequence: {
    title: '実装を切り替えて進もう',
    program: program(
      `Turtle 亀(3, 3);
TrailAction trailAction;
GateAction gateAction;
for (int i = 0; i < 2; i++) {
  apply(gateAction, 亀);
  apply(trailAction, 亀);
}`,
      [],
      directions
    ),
    generation: edits('call'),
  },
} as const;
