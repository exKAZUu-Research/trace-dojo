import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonModule1: {
    title: 'math モジュールで決める長さ',
    program: `# 標準モジュール math を読み込む。
import math

class MyTurtle:
    def __init__(self):
        self._t = Turtle(<1-6>, <0-3>)

    def draw_line(self):
        for i in range(self._length()):
            self._t.前に進む()

    def _length(self):
        return 1

class FastTurtle(MyTurtle):
    def _length(self):
        # math.isqrt(n) は、n の平方根の整数部分を返す。
        return math.isqrt(17)

fast = FastTurtle()
fast.draw_line()`,
  },
  pythonModule2: {
    title: '取り込んだ gcd で繰り返す',
    program: `# math モジュールから、最大公約数を返す関数 gcd だけを取り込む。
from math import gcd

class LineTurtle:
    def __init__(self):
        self._t = Turtle(<1-6>, 0)

    def draw(self):
        for i in range(gcd(6, <8-10>)):
            self._forward()

    def _forward(self):
        self._t.前に進む()

class BoldLineTurtle(LineTurtle):
    def _forward(self):
        self._t.左を向く()
        self._t.前に進む()
        self._t.右を向く()
        self._t.前に進む()
        self._t.右を向く()
        self._t.前に進む()
        self._t.左を向く()

kame = BoldLineTurtle()
kame.draw()`,
  },
  pythonModule3: {
    title: '自分の gcd と math の gcd',
    program: `import math

# math.gcd とは別の、自分で定義した関数。
def gcd(a, b):
    return a - b

class LineTurtle:
    def __init__(self, x, y):
        self._t = Turtle(x, y)

    def draw(self, steps):
        for i in range(steps):
            self._forward()

    def _forward(self):
        self._t.前に進む()

class LongLineTurtle(LineTurtle):
    def _forward(self):
        self._t.前に進む()
        self._t.前に進む()

line = LineTurtle(<0-3>, 1)
line.draw(gcd(6, 2))
long_line = LongLineTurtle(<4-7>, 1)
long_line.draw(math.gcd(6, 2))`,
  },
  pythonDefaultArgument1: {
    title: '歩数を省くと三歩',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<3-7>, <1-4>)

    def draw_line(self, steps=3):
        for i in range(steps):
            self.t.前に進む()

class CurveTurtle(MyTurtle):
    def draw_curve(self):
        self.draw_line(2)
        self.t.左を向く()
        self.draw_line()

kame = CurveTurtle()
kame.draw_curve()`,
  },
  pythonVariableArguments1: {
    title: '合図をいくつでも渡す',
    program: `class MyTurtle:
    def __init__(self):
        self._t = Turtle(<2-6>, <0-3>)

    def operate(self, *commands):
        for command in commands:
            if command == "up":
                self._t.前に進む()
            elif command == "left":
                self._t.左を向く()
                self._t.前に進む()
                self._t.右を向く()

kame = MyTurtle()
kame.operate("up", "left")
kame.operate()
kame.operate("up", "up")`,
  },
  pythonDefaultArgument2: {
    title: '二つでも三つでも最大値',
    program: `def largest(a, b, c=0):
    if a >= b and a >= c:
        return a
    elif b >= c:
        return b
    else:
        return c

class MyTurtle:
    def __init__(self):
        self.t = Turtle(<3-7>, <0-3>)

    def draw_line(self, steps):
        for i in range(steps):
            self.t.前に進む()

kame = MyTurtle()
kame.draw_line(largest(1, 4))
kame.t.左を向く()
kame.draw_line(largest(2, 1, 3))
kame.t.左を向く()
kame.draw_line(largest(3, 2))
kame.t.左を向く()
kame.draw_line(largest(1, 2, 2))
kame.t.左を向く()`,
  },
  pythonDefaultArgument3: {
    title: '縦だけでも縦横でも動く',
    program: `class MyTurtle:
    def __init__(self):
        self._t = Turtle(<2-4>, <2-4>)

    def move(self, dy, dx=0):
        while dy > 0:
            dy -= 1
            self._t.前に進む()
        while dy < 0:
            dy += 1
            self._t.後に戻る()
        if dx != 0:
            self._t.右を向く()
            while dx > 0:
                dx -= 1
                self._t.前に進む()
            while dx < 0:
                dx += 1
                self._t.後に戻る()
            self._t.左を向く()

kame = MyTurtle()
kame.move(3)
kame.move(-2, 3)
kame.move(-3)
kame.move(0, -5)
kame.move(2, 1)
kame.move(1)`,
  },
  pythonOverrideDefault1: {
    title: '省いたときの歩数が違う',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self, steps=2):
        for i in range(steps):
            self.t.前に進む()

class MyTurtle2(MyTurtle):
    def draw_line(self, steps=4):
        super().draw_line(steps)

class MyTurtle3(MyTurtle):
    def draw_line(self, steps=3):
        super().draw_line(steps)

m2 = MyTurtle2(<4-7>, 0)
m2.draw_line()
m3 = MyTurtle3(<3-6>, 0)
m3.draw_line()
turtles = [m2, m3]
for turtle in turtles:
    turtle.t.左を向く()
    turtle.draw_line()`,
  },
  pythonOverrideDefault2: {
    title: '渡した歩数と省いた歩数',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self, steps=2):
        for i in range(steps):
            self.t.前に進む()

class MyTurtle2(MyTurtle):
    def draw_line(self, steps=3):
        super().draw_line(steps)

class MyTurtle3(MyTurtle):
    def draw_line(self, steps=4):
        super().draw_line(steps)

m2 = MyTurtle2(<5-7>, <0-3>)
m2.draw_line(1)
m3 = MyTurtle3(4, 3)
m3.draw_line(2)
turtles = [m2, m3]
for turtle in turtles:
    turtle.t.左を向く()
    turtle.draw_line()`,
  },
  pythonOverrideDefault3: {
    title: '歩数を二倍にして親へ渡す',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self, steps=2):
        for i in range(steps):
            self.t.前に進む()

class MyTurtle2(MyTurtle):
    def draw_line(self, steps=3):
        super().draw_line(steps)

class MyTurtle3(MyTurtle2):
    def draw_line(self, steps=3):
        # MyTurtle2 クラスの draw_line() を呼ぶ。
        super().draw_line(steps * 2)

m1 = MyTurtle(2, <0-2>)
m1.draw_line(4)
m2 = MyTurtle2(<4-7>, 3)
m2.draw_line(3)
m3 = MyTurtle3(6, <0-2>)
m3.draw_line(1)
turtles = [m1, m2, m3]
for turtle in turtles:
    turtle.t.左を向く()
    turtle.draw_line()`,
  },
  pythonChallengeII6OmittedAmount: {
    title: '省くと覚えた値を使う',
    program: `class Dial:
    def __init__(self):
        self.t = Turtle(<3-6>, 4)
        self.amount = 2

    def act(self, value=None):
        if value is None:
            value = self.amount
        if value > 1:
            self.t.後に戻る()
        self.t.左を向く()

d = Dial()
d.act()
d.amount = 1
d.act()
d.act(3)`,
    generation: generation.modifiers,
  },
  pythonChallengeII6NamedSettings: {
    title: '名前を付けて渡す設定',
    program: `class Dial:
    def __init__(self):
        self.t = Turtle(<2-5>, 3)
        self.count = 1
        self.left = False

    def set(self, count=None, left=None):
        if count is not None:
            self.count = count
        if left is not None:
            self.left = left

    def move(self):
        if self.left:
            self.t.左を向く()
        if self.count > 0:
            self.t.前に進む()

d = Dial()
d.set(left=True)
d.move()
d.set(count=0)
d.move()
d.set(count=2, left=False)
d.move()`,
    generation: generation.modifiers,
  },
  pythonChallengeII6SecondIsOptional: {
    title: '二つ目は渡さなくてもよい',
    program: `class Dial:
    def __init__(self):
        self.t = Turtle(<3-6>, 3)
        self.left = 0
        self.right = 0

    def change(self, first, second=None):
        self.left = first
        if second is not None:
            self.right = second

    def move(self):
        if self.left < self.right:
            self.t.左を向く()
        else:
            self.t.右を向く()
        self.t.前に進む()

d = Dial()
d.change(1, 2)
d.move()
d.change(3)
d.move()
d.change(0, 3)
d.move()`,
    generation: generation.modifiers,
  },
  pythonChallengeII6GivenOrSaved: {
    title: '渡した亀か、預けた亀か',
    program: `class Dial:
    def __init__(self, initial):
        self.saved = initial

    def draw(self, target=None):
        if target is None:
            target = self.saved
        target.左を向く()
        target.前に進む()

a = Turtle(<4-7>, 3)
b = Turtle(2, 1)
d = Dial(a)
d.draw(b)
d.draw()
b.後に戻る()
d.draw()`,
    generation: generation.modifiers,
  },
  pythonChallengeII6CountAndTurn: {
    title: '数も向きも一つの命令で',
    program: `class Dial:
    def __init__(self):
        self.t = Turtle(<2-5>, 3)
        self.count = 0

    def command(self, count=None, turn=False):
        if turn:
            self.t.左を向く()
        if count is not None:
            self.count = count

    def move(self):
        if self.count == 2:
            self.t.前に進む()
        self.t.右を向く()

d = Dial()
d.command(2)
d.move()
d.command(turn=True)
d.move()
d.command(0, True)
d.move()`,
    generation: generation.modifiers,
  },
  pythonChallengeII6ChildDefault: {
    title: '子だけが省略できる引数',
    program: `class Parent:
    def __init__(self):
        self.t = Turtle(<3-6>, 2)

    def act(self, value):
        if value > 0:
            self.t.前に進む()
        self.t.左を向く()

class Child(Parent):
    def act(self, value=0):
        super().act(value)
        self.t.前に進む()

d = Child()
d.act(1)
d.act()
d.act(2)
d.t.右を向く()`,
    generation: generation.modifiers,
  },
  pythonChallengeII6ParentCallsChild: {
    title: '親が省いた引数は子が決める',
    program: `class Parent:
    def __init__(self):
        self.t = Turtle(<0-3>, 3)

    def act(self, value=1):
        self.t.前に進む()

    def twice(self):
        self.act()
        self.act(0)
        self.t.左を向く()

class Child(Parent):
    def act(self, value=2):
        if value > 1:
            self.t.右を向く()
        self.t.前に進む()

d = Child()
d.twice()
d.act(1)
d.twice()`,
    generation: generation.modifiers,
  },
  pythonChallengeII6SuperWithTwo: {
    title: '省いたときだけ親に二を渡す',
    program: `class Parent:
    def __init__(self):
        self.t = Turtle(<4-7>, 2)

    def act(self, value=0):
        if value == 2:
            self.t.左を向く()
        self.t.前に進む()

class Child(Parent):
    def act(self, value=None):
        if value is None:
            super().act(2)
            self.t.右を向く()
        else:
            super().act(value)

d = Child()
d.act()
d.act(2)
d.act()
d.act(1)`,
    generation: generation.modifiers,
  },
  pythonChallengeII6SumOfArguments: {
    title: 'いくつ渡しても合計する',
    program: `class Dial:
    def __init__(self):
        self.t = Turtle(<3-6>, 3)
        self.amount = 0

    def load(self, *values):
        self.amount = sum(values)

    def move(self):
        if self.amount > 2:
            self.t.左を向く()
        self.t.前に進む()

d = Dial()
values = [2, 1]
d.load(*values)  # リストの要素を一つずつ引数として渡す。
d.move()
d.load(2)
d.move()
values[1] = 4
d.load(*values)
d.move()`,
    generation: generation.modifiers,
  },
  pythonChallengeII6AnyOrder: {
    title: '名前で渡せば順番は自由',
    program: `class Order:
    @staticmethod
    def act(target, value=0):
        if value == 1:
            target.左を向く()
        target.前に進む()

a = Turtle(<4-7>, 3)
b = Turtle(4, 1)
Order.act(a, 1)
Order.act(value=1, target=b)
Order.act(b)
Order.act(target=a)
a.右を向く()
b.後に戻る()`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
