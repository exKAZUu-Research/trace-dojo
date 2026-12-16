import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonInheritance1: {
    title: '線を描く力を受け継ぐ',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<3-6>, <1-4>)

    def draw_line(self):
        self.t.前に進む()
        self.t.前に進む()

class CurveTurtle(MyTurtle):
    def draw_curve(self):
        self.draw_line()
        self.t.左を向く()
        self.draw_line()

kame = CurveTurtle()
kame.draw_curve()`,
  },
  pythonInheritance2: {
    title: '親の __init__ に任せる',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self):
        self.t.前に進む()
        self.t.前に進む()

class StepTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, 1)

    def draw_step(self):
        self.t.左を向く()
        self.draw_line()
        self.t.右を向く()
        self.draw_line()

kame = StepTurtle(<2-7>)
kame.draw_step()`,
  },
  pythonInheritance3: {
    title: '計算した出発点を親へ渡す',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self):
        self.t.前に進む()
        self.t.前に進む()

class CurveTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p * 2, p)

    def draw_curve(self):
        self.draw_line()
        self.t.左を向く()
        self.draw_line()

kame = CurveTurtle(<2-4>)
kame.draw_curve()
kame.draw_line()`,
  },
  pythonInheritance4: {
    title: '孫のクラスが描く四角',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<3-6>, <1-4>)

    def draw_line(self):
        self.t.前に進む()
        self.t.前に進む()

class CurveTurtle(MyTurtle):
    def draw_curve(self):
        self.draw_line()
        self.t.左を向く()
        self.draw_line()

class SquareTurtle(CurveTurtle):
    def draw_square(self):
        self.draw_curve()
        self.t.左を向く()
        self.draw_curve()

kame = SquareTurtle()
kame.draw_square()`,
  },
  pythonOverride1: {
    title: '長さだけを変える子',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<1-5>, <0-3>)

    def draw_line(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 1

class FastTurtle(MyTurtle):
    def length(self):
        return 4

kame = FastTurtle()
kame.draw_line()`,
  },
  pythonOverride2: {
    title: '親の長さに足し引きする',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<2-6>, <0-2>)

    def draw_line(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 3

class LongTurtle(MyTurtle):
    def length(self):
        # 親クラス (MyTurtle) の length() を呼び出す。
        return super().length() * 2

class ShortTurtle(LongTurtle):
    def length(self):
        # 親クラス (LongTurtle) の length() を呼び出す。
        return super().length() - 1

kame = ShortTurtle()
kame.draw_line()`,
  },
  pythonOverride3: {
    title: '二度描いて角にする',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<3-7>, <0-4>)

    def draw(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 4

class CurveTurtle(MyTurtle):
    def draw(self):
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()
        self.t.左を向く()
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()

    def length(self):
        # 親クラス (MyTurtle) の length() を呼び出す。
        return super().length() - 1

kame = CurveTurtle()
kame.draw()`,
  },
  pythonPolymorphism1: {
    title: '同じ呼び出しで違う長さ',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 4

class SlowTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, 2)

    def length(self):
        return 3

turtles = [SlowTurtle(<4-7>), MyTurtle(<1-4>, 1)]
for turtle in turtles:
    turtle.draw_line()`,
  },
  pythonPolymorphism2: {
    title: '同じ呼び出しで違う形',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 2

class FastTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, 0)

    def length(self):
        return 4

class CurveTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, p - 2)

    def draw(self):
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()
        self.t.左を向く()
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()

turtles = [CurveTurtle(<4-7>), FastTurtle(<0-2>)]
for turtle in turtles:
    turtle.draw()`,
  },
  pythonPolymorphism3: {
    title: '三種類の亀に同じ合図',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 2

class FastTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, 0)

    def length(self):
        return 4

class CurveTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, p - 1)

    def draw(self):
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()
        self.t.右を向く()
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()

turtles = [MyTurtle(6, <3-5>), FastTurtle(<4-7>), CurveTurtle(1)]
for turtle in turtles:
    turtle.draw()
    turtle.t.左を向く()
    turtle.draw()`,
  },
  pythonChallengeII5InheritedCount: {
    title: '子が減らす親の回数',
    program: `class Base:
    def __init__(self):
        self.t = Turtle(<3-6>, 2)
        self.count = 4

    def act(self):
        self.count -= 1
        if self.count < 2:
            self.t.左を向く()
        self.t.前に進む()

class Brake(Base):
    def slow(self):
        self.count -= 2

b = Brake()
b.act()
b.slow()
b.act()
b.act()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5SwappedOrder: {
    title: '進んでから曲がる子',
    program: `class Base:
    def __init__(self, x):
        self.t = Turtle(x, 2)

    def act(self):
        self.t.左を向く()
        self.t.前に進む()

class Reverse(Base):
    def act(self):
        self.t.前に進む()
        self.t.左を向く()

a = Base(<4-7>)
b = Reverse(2)
a.act()
b.act()
b.act()
a.act()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5StepBackAfter: {
    title: '親の動きに一歩付け足す',
    program: `class Base:
    def __init__(self):
        self.t = Turtle(<3-6>, 2)

    def act(self):
        self.t.前に進む()
        self.t.左を向く()
        self.t.前に進む()

class Returner(Base):
    def act(self):
        super().act()
        self.t.後に戻る()

a = Returner()
a.act()
a.t.右を向く()
a.act()
a.t.前に進む()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5DoubledMode: {
    title: '二倍して渡し、一つ減らす',
    program: `class Base:
    def __init__(self, value):
        self.t = Turtle(<3-6>, 2)
        self.mode = value

    def act(self):
        if self.mode == 1:
            self.t.左を向く()
        self.t.前に進む()
        self.mode -= 1

class Shifted(Base):
    def __init__(self, value):
        super().__init__(value * 2)
        self.mode -= 1

a = Shifted(2)
a.act()
a.act()
a.t.右を向く()
a.act()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5TwoUnits: {
    title: '親のまとめ役が子を呼ぶ',
    program: `class Base:
    def __init__(self):
        self.t = Turtle(<3-6>, 3)
        self.count = 0

    def unit(self):
        self.t.前に進む()

    def pair(self):
        self.unit()
        self.unit()

class Alternating(Base):
    def unit(self):
        self.count += 1
        if self.count % 2 == 1:
            self.t.左を向く()
        self.t.前に進む()

a = Alternating()
a.pair()
a.pair()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5SelectedChild: {
    title: '選び直すと動きも変わる',
    program: `class Base:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def act(self):
        self.t.前に進む()

class Left(Base):
    def act(self):
        self.t.左を向く()
        self.t.前に進む()

class Right(Base):
    def act(self):
        self.t.前に進む()
        self.t.右を向く()

a = Right(1, 2)
b = Left(<4-7>, 3)
selected = b
selected.act()
selected = a
selected.act()
selected = b
selected.act()
a.act()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5PickFromChoices: {
    title: 'リストの順番と動かす順番',
    program: `class Base:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def act(self):
        self.t.前に進む()

class Corner(Base):
    def act(self):
        self.t.左を向く()
        self.t.前に進む()
        self.t.右を向く()

class Retreat(Base):
    def act(self):
        self.t.後に戻る()
        self.t.右を向く()

a = Corner(<4-7>, 4)
b = Retreat(2, 4)
choices = [a, b]
first = choices[1]
second = choices[0]
first.act()
second.act()
first.act()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5HalfOverridden: {
    title: '後半だけを変えた子',
    program: `class Base:
    def __init__(self):
        self.t = Turtle(<2-5>, 1)

    def first(self):
        self.t.前に進む()
        self.t.左を向く()

    def second(self):
        self.t.前に進む()

    def draw(self):
        self.first()
        self.second()

class Changed(Base):
    def second(self):
        self.t.右を向く()
        self.t.前に進む()

a = Changed()
a.draw()
a.draw()
a.t.左を向く()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5ThreeGenerations: {
    title: '三世代の動きをつなげる',
    program: `class Base:
    def __init__(self):
        self.t = Turtle(<3-6>, 4)

    def act(self):
        self.t.後に戻る()
        self.t.左を向く()

class Middle(Base):
    def act(self):
        super().act()
        self.t.前に進む()

class Last(Middle):
    def act(self):
        super().act()
        self.t.右を向く()

a = Last()
a.act()
a.t.左を向く()
a.act()
a.t.前に進む()`,
    generation: generation.modifiers,
  },
  pythonChallengeII5EvenUsesParent: {
    title: '偶数回だけ親の動き',
    program: `class Base:
    def __init__(self):
        self.t = Turtle(<3-6>, 2)
        self.count = 0

    def act(self):
        self.t.前に進む()

class Alternating(Base):
    def act(self):
        self.count += 1
        if self.count % 2 == 0:
            super().act()
        else:
            self.t.左を向く()
            self.t.前に進む()

a = Alternating()
a.act()
a.act()
a.act()
a.act()`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
