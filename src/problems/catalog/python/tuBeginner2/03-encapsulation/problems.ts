import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonEncapsulation: {
    title: 'カプセル化',
    program: `class MyTurtle:
    def __init__(self):
        self._t = Turtle(<1-4>, 0)
        self._speed = 1

    def move_forward(self):
        for i in range(self._speed):
            self._t.前に進む()

    def change_speed(self, speed):
        self._speed = speed

kame = MyTurtle()
kame.move_forward()
kame.change_speed(<2-5>)
kame.move_forward()`,
  },
  pythonWithoutEncapsulation: {
    title: 'カプセル化なし(1)',
    program: `def draw_square(t, size):
    for i in range(4):
        for j in range(size - 1):
            t.前に進む()
        t.左を向く()

t = Turtle(<4-7>, <1-4>)
draw_square(t, 3)
draw_square(t, 2)`,
  },
  pythonWithEncapsulation: {
    title: 'カプセル化あり(1)',
    program: `class SquareTurtle:
    def __init__(self):
        self._t = Turtle(<2-5>, <3-6>)

    def draw(self, size):
        for i in range(4):
            for j in range(size - 1):
                self._t.後に戻る()
            self._t.右を向く()

kame = SquareTurtle()
kame.draw(2)
kame.draw(3)`,
  },
  pythonWithoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `def draw_line(t, speed):
    for i in range(speed):
        t.前に進む()

def draw_curve(t, speed):
    draw_line(t, speed)
    t.左を向く()
    draw_line(t, speed)

t = Turtle(<4-7>, <0-3>)
draw_curve(t, 3)`,
  },
  pythonWithEncapsulation2: {
    title: 'カプセル化あり(2)',
    program: `class CurveTurtle:
    def __init__(self):
        self._t = Turtle(<0-3>, <4-7>)

    def draw(self, speed):
        self._draw_line(speed)
        self._t.左を向く()
        self._draw_line(speed)

    # 名前が _ で始まるメソッドや属性は、クラスの外から使わない約束である。
    def _draw_line(self, speed):
        for i in range(speed):
            self._t.後に戻る()

kame = CurveTurtle()
kame.draw(2)`,
  },
  pythonWithEncapsulation3: {
    title: 'カプセル化あり(3)',
    program: `class MyTurtle:
    def __init__(self, x, y, speed):
        self._t = Turtle(x, y)
        self._speed = speed

    @property
    def speed(self):
        return self._speed

    def move_forward(self):
        for i in range(self._speed):
            self._t.前に進む()

kame = MyTurtle(<4-7>, 0, <1-3>)
kame.move_forward()
kame.move_forward()
# 参照されなくなった亀は、盤面から消えることとする。
kame = MyTurtle(1, 1, kame.speed + 2)
kame.move_forward()`,
  },
  pythonWithEncapsulation4: {
    title: 'カプセル化あり(4)',
    program: `class MyTurtle:
    def __init__(self, x, y, speed):
        self._t = Turtle(x, y)
        self.speed = speed

    @property
    def speed(self):
        return self._speed

    @speed.setter
    def speed(self, value):
        if value < 0:
            self._speed = 0
        elif value > 4:
            self._speed = 4
        else:
            self._speed = value

    def move_forward(self):
        for i in range(self._speed):
            self._t.前に進む()

    def move_backward(self):
        for i in range(self._speed):
            self._t.後に戻る()

kame = MyTurtle(<3-6>, 6, 3)
kame.move_backward()
kame.speed = kame.speed * 2 - 4
kame.move_backward()
kame.speed = -5
kame.move_backward()
kame.speed = 50
kame.move_forward()`,
  },
  pythonWithEncapsulation5: {
    title: 'カプセル化あり(5)',
    program: `class MyTurtle:
    def __init__(self, x, y, speed):
        self._t = Turtle(x, y)
        self._speed = speed

    def move_forward(self):
        # abs(self._speed) は、self._speed の絶対値を返す。
        for i in range(abs(self._speed)):
            self._t.前に進む()

    def change_speed(self, speed):
        if self._speed * speed < 0:
            self._t.左を向く()
            self._t.左を向く()
        self._speed = speed

kame = MyTurtle(<1-4>, 1, -2)
kame.move_forward()
kame.change_speed(3)
kame.move_forward()
kame.change_speed(-5)
kame.move_forward()`,
  },
  pythonWithEncapsulation6: {
    title: 'カプセル化あり(6)',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self._t = Turtle(x, y)

    def move_forward(self):
        self._t.前に進む()

    def teleport(self, x, y):
        # 参照されなくなった元の亀は、盤面から消えることとする。
        self._t = Turtle(x, y)

kame = MyTurtle(<0-3>, 1)
kame.move_forward()
kame.teleport(<4-7>, 3)
kame.move_forward()
kame.move_forward()
kame.teleport(3, 2)`,
  },
  pythonWithEncapsulation7: {
    title: 'カプセル化あり(7)',
    program: `class MyTurtle:
    def __init__(self, x, y):
        self._t = Turtle(x, y)
        self._operation = "B"

    def set_operation(self, operation):
        self._operation = operation

    def operate(self):
        for ch in self._operation:
            match ch:
                case "F":
                    self._t.前に進む()
                case "B":
                    self._t.後に戻る()
                case "R":
                    self._t.右を向く()
                case "L":
                    self._t.左を向く()

kame = MyTurtle(<0-3>, <1-4>)
kame.set_operation("FRFFL")
kame.operate()
kame.set_operation("XBL")
kame.operate()`,
  },
  pythonChallengeII3OnlyOneToThree: {
    title: '範囲を確かめるメソッド',
    program: `class Gate:
    def __init__(self):
        self._t = Turtle(<3-6>, <3-5>)
        self._amount = 2

    def set_amount(self, value):
        if 1 <= value <= 3:
            self._amount = value

    def use(self):
        if self._amount == 3:
            self._t.後に戻る()
        self._t.左を向く()

g = Gate()
g.set_amount(3)
g.use()
g.set_amount(5)
g.use()
g.set_amount(1)
g.use()
g.use()`,
    generation: generation.modifiers,
  },
  pythonChallengeII3Wallet: {
    title: '足りないときは進めない',
    program: `class Wallet:
    def __init__(self):
        self._t = Turtle(<3-6>, <1-3>)
        self._left = 4

    def spend(self, amount):
        if amount <= self._left:
            self._left -= amount
            self._t.前に進む()
        self._t.左を向く()

w = Wallet()
w.spend(3)
w.spend(2)
w.spend(1)
w.spend(1)`,
    generation: generation.modifiers,
  },
  pythonChallengeII3FlipDirection: {
    title: '設定を切り替えるメソッド',
    program: `class Switch:
    def __init__(self):
        self._t = Turtle(<2-5>, <2-4>)
        self._left = True

    def toggle(self):
        self._left = not self._left

    def move(self):
        if self._left:
            self._t.左を向く()
        else:
            self._t.右を向く()
        self._t.前に進む()

s = Switch()
s.move()
s.move()
s.toggle()
s.move()
s.toggle()
s.move()`,
    generation: generation.modifiers,
  },
  pythonChallengeII3ResetOnlyCount: {
    title: '回数だけを初めに戻す',
    program: `class Pulse:
    def __init__(self):
        self._t = Turtle(<3-6>, <1-3>)
        self._count = 0

    def reset(self):
        self._count = 0

    def pulse(self):
        self._count += 1
        if self._count == 2:
            self._t.左を向く()
        self._t.前に進む()

p = Pulse()
p.pulse()
p.pulse()
p.reset()
p.pulse()
p.pulse()`,
    generation: generation.modifiers,
  },
  pythonChallengeII3OldReading: {
    title: '前に読み取った数と比べる',
    program: `class Meter:
    def __init__(self):
        self._t = Turtle(<2-5>, <3-5>)
        self._count = 2

    @property
    def count(self):
        return self._count

    def increase(self):
        self._count += 1
        self._t.後に戻る()

    def choose(self, saved):
        if saved < self._count:
            self._t.左を向く()
        else:
            self._t.右を向く()
        self._t.前に進む()

m = Meter()
saved = m.count
m.increase()
m.choose(saved)
current = m.count
m.choose(current)
m.increase()
m.choose(saved)`,
    generation: generation.modifiers,
  },
  pythonChallengeII3TakeAndReturn: {
    title: '全部引き出して戻す',
    program: `class Purse:
    def __init__(self):
        self._t = Turtle(<3-6>, <1-3>)
        self._credit = 3

    def withdraw(self):
        old = self._credit
        self._credit = 0
        return old

    def deposit(self, value):
        self._credit += value

    def mark(self):
        if self._credit > 2:
            self._t.前に進む()
        self._t.左を向く()

p = Purse()
taken = p.withdraw()
p.mark()
p.deposit(taken)
p.mark()
p.mark()`,
    generation: generation.modifiers,
  },
  pythonChallengeII3NarrowOrWide: {
    title: '縦横の大きさで選ぶ動き',
    program: `class Frame:
    def __init__(self):
        self._t = Turtle(<3-6>, <2-4>)
        self._width = 2
        self._height = 2

    def resize(self, width, height):
        self._width = width
        self._height = height

    def mark(self):
        if self._width < self._height:
            self._t.左を向く()
        self._t.前に進む()

f = Frame()
f.resize(1, 3)
f.mark()
f.resize(3, 1)
f.mark()
f.mark()`,
    generation: generation.modifiers,
  },
  pythonChallengeII3EveryThird: {
    title: '回数がたまるのを待つ亀',
    program: `class Collector:
    def __init__(self):
        self._t = Turtle(<2-5>, <2-4>)
        self._pending = 1

    def request(self):
        self._pending += 1
        if self._pending == 3:
            self._t.左を向く()
            self._t.後に戻る()
            self._pending = 0

c = Collector()
c.request()
c.request()
c.request()
c.request()
c.request()`,
    generation: generation.modifiers,
  },
  pythonChallengeII3LowestLevel: {
    title: '下限と上限のある目盛り',
    program: `class Dial:
    def __init__(self):
        self._t = Turtle(<3-6>, <1-3>)
        self._level = 2

    def raise_level(self):
        if self._level < 3:
            self._level += 1

    def lower_level(self):
        if self._level > 1:
            self._level -= 1

    def mark(self):
        if self._level == 1:
            self._t.左を向く()
        self._t.前に進む()

d = Dial()
d.lower_level()
d.lower_level()
d.mark()
d.raise_level()
d.mark()
d.lower_level()
d.mark()`,
    generation: generation.modifiers,
  },
  pythonChallengeII3CountdownTicket: {
    title: '更新前の値を返すメソッド',
    program: `class Ticket:
    def __init__(self):
        self._t = Turtle(<3-6>, <3-5>)
        self._next = 3

    def take(self):
        old = self._next
        self._next -= 1
        return old

    def mark(self, value):
        if value == self._next:
            self._t.右を向く()
        else:
            self._t.左を向く()
        self._t.前に進む()

k = Ticket()
first = k.take()
k.mark(first)
second = k.take()
k.mark(second)
k.mark(second - 1)`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
