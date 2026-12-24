import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonMakeClass1: {
    title: 'クラスを作ろう(1)',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<1-4>, <0-3>)
        self.speed = 1

    def move_forward(self):
        for i in range(self.speed):
            self.t.前に進む()

kame = MyTurtle()
kame.move_forward()
kame.speed = 2
kame.move_forward()`,
  },
  pythonMakeClass2: {
    title: 'クラスを作ろう(2)',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<4-7>, <0-2>)
        self.speed = 2

    def move_diagonally(self):
        for i in range(self.speed):
            self.t.前に進む()
            self.t.左を向く()
            self.t.前に進む()
            self.t.右を向く()

kame = MyTurtle()
kame.move_diagonally()
kame.speed = 1
kame.move_diagonally()`,
  },
  pythonMakeClass3: {
    title: 'クラスを作ろう(3)',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<5-7>, <0-3>)
        self.size = 4

    def draw_square(self):
        for i in range(self.size * 4):
            if i % self.size == self.size - 1:
                self.t.左を向く()
            else:
                self.t.前に進む()

kame = MyTurtle()
kame.draw_square()
kame.size = 2
kame.draw_square()`,
  },
  pythonMakeClass4: {
    title: 'クラスを作ろう(4)',
    program: `class MyTurtle:
    def __init__(self):
        self.fast = Turtle(<0-2>, 6)
        self.slow = Turtle(<4-7>, 0)
        self.speed = 1

    def move(self):
        for i in range(self.speed):
            self.fast.後に戻る()
            self.fast.後に戻る()
            self.slow.前に進む()

    def turn_left(self):
        self.fast.左を向く()
        self.slow.左を向く()

kame = MyTurtle()
kame.move()
kame.speed = 2
kame.turn_left()
kame.move()`,
  },
  pythonMakeClass5: {
    title: 'クラスを作ろう(5)',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<4-7>, <0-3>)
        self.operation = "FLFFR"

    def operate(self):
        for ch in self.operation:
            match ch:
                case "F":
                    self.t.前に進む()
                case "R":
                    self.t.右を向く()
                case "L":
                    self.t.左を向く()

kame = MyTurtle()
kame.operate()
kame.operation = "FFRFFL"
kame.operate()`,
  },
  pythonMakeClass6: {
    title: 'クラスを作ろう(6)',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<4-7>, <0-3>)
        self.speed = 3

    def move_forward(self):
        for i in range(self.speed):
            self.t.前に進む()
        self.speed -= 1

    def turn_right(self):
        self.t.右を向く()

    def turn_left(self):
        self.t.左を向く()

kame = MyTurtle()
kame.turn_left()
kame.move_forward()
kame.turn_right()
kame.move_forward()
kame.move_forward()`,
  },
  pythonInit1: {
    title: 'コンストラクタ(1)',
    program: `class MyTurtle:
    def __init__(self, x, y, speed):
        self.t = Turtle(x, y)
        self.speed = speed

    def move_backward(self):
        for i in range(self.speed):
            self.t.後に戻る()

kame = MyTurtle(<3-6>, 6, <2-4>)
kame.move_backward()
kame.speed = 1
kame.move_backward()`,
  },
  pythonInit2: {
    title: 'コンストラクタ(2)',
    program: `class MyTurtle:
    def __init__(self, x, y, operation):
        self.t = Turtle(x, y)
        self.operation = operation

    def operate(self):
        for ch in self.operation:
            match ch:
                case "F":
                    self.t.前に進む()
                case "B":
                    self.t.後に戻る()
                case "R":
                    self.t.右を向く()
                case "L":
                    self.t.左を向く()

kame = MyTurtle(<4-7>, <0-3>, "FLFRFFB")
kame.operate()`,
  },
  pythonInit3: {
    title: 'コンストラクタ(3)',
    program: `class MyTurtle:
    def __init__(self, speed):
        self.t = Turtle(<3-6>, 3)
        self.speed = speed

    def move_forward(self):
        for i in range(self.speed):
            self.t.前に進む()
        self.speed += 1

    def turn_right(self):
        self.t.右を向く()

    def turn_left(self):
        self.t.左を向く()

kame = MyTurtle(<0-2>)
kame.move_forward()
kame.move_forward()
kame.turn_left()
kame.move_forward()
kame.turn_right()`,
  },
  pythonInit4: {
    title: 'コンストラクタ(4)',
    program: `class TurtleMover:
    def __init__(self, t):
        self.t = t

    def move_square(self, size):
        for i in range(size * 4):
            if i % size == size - 1:
                self.t.左を向く()
            else:
                self.t.前に進む()

t1 = Turtle(5, 3)
t2 = Turtle(6, 0)
mover = TurtleMover(t1)
mover.move_square(2)
mover.t = Turtle(<2-5>, 3)
mover.move_square(3)
mover.t = t2  # 参照されなくなった亀は、盤面から消えることとする。
mover.move_square(3)`,
  },
  pythonChallengeII2LimitedRetreat: {
    title: '動ける回数の上限',
    program: `class Budget:
    def __init__(self, amount):
        self.t = Turtle(<3-6>, <3-5>)
        self.remaining = amount

    def use(self):
        if self.remaining > 0:
            self.t.後に戻る()
            self.remaining -= 1

b = Budget(2)
b.use()
b.t.左を向く()
b.use()
b.use()
b.t.右を向く()
b.t.前に進む()`,
    generation: generation.objects,
  },
  pythonChallengeII2ReadyToGo: {
    title: 'コンストラクタの中で動く亀',
    program: `class Compass:
    def __init__(self, x, y):
        self.t = Turtle(x, y)
        self.t.左を向く()
        self.t.前に進む()

    def advance(self):
        self.t.前に進む()
        self.t.右を向く()

c = Compass(<4-6>, <1-4>)
c.advance()
c.t.右を向く()
c.advance()
c.t.後に戻る()
c.advance()`,
    generation: generation.objects,
  },
  pythonChallengeII2SeparateCounts: {
    title: '亀ごとに数える回数',
    program: `class Counter:
    def __init__(self, x):
        self.t = Turtle(x, 5)
        self.count = 0

    def tick(self):
        self.count += 1
        if self.count == 3:
            self.t.左を向く()
        self.t.後に戻る()

a = Counter(<1-3>)
b = Counter(<4-6>)
a.tick()
a.tick()
b.tick()
a.tick()
b.t.左を向く()`,
    generation: generation.objects,
  },
  pythonChallengeII2SizeAndSelfSize: {
    title: 'size と self.size',
    program: `class Memory:
    def __init__(self, size):
        self.t = Turtle(<3-6>, <1-3>)
        self.size = size

    def store(self, size):
        size += self.size
        self.size = size - 2
        if size > 2:
            self.t.前に進む()

m = Memory(1)
m.store(3)
m.t.左を向く()
m.store(0)
m.t.右を向く()
m.store(3)
m.t.後に戻る()`,
    generation: generation.objects,
  },
  pythonChallengeII2BorrowedTurtle: {
    title: '同じ亀を内と外から操る',
    program: `class Partner:
    def __init__(self, source):
        self.partner = source

    def corner(self):
        self.partner.左を向く()
        self.partner.前に進む()
        self.partner.右を向く()

t = Turtle(<3-6>, <2-4>)
p = Partner(t)
t.後に戻る()
p.corner()
t.前に進む()
p.corner()
t.右を向く()
t.前に進む()`,
    generation: generation.objects,
  },
  pythonChallengeII2OneCallLate: {
    title: '一回遅れで動く亀',
    program: `class Delayed:
    def __init__(self):
        self.t = Turtle(<3-6>, <3-5>)
        self.previous = 0

    def request(self, value):
        if self.previous > 0:
            self.t.後に戻る()
        self.previous = value

d = Delayed()
d.request(2)
d.t.左を向く()
d.request(0)
d.t.左を向く()
d.request(1)
d.request(0)
d.t.右を向く()
d.t.前に進む()`,
    generation: generation.objects,
  },
  pythonChallengeII2TurnSwitch: {
    title: '曲がるかどうかのスイッチ',
    program: `class Signal:
    def __init__(self):
        self.t = Turtle(<3-6>, <1-3>)
        self.turn = True
        self.count = 0

    def act(self):
        if self.turn:
            self.t.左を向く()
        self.t.前に進む()
        self.count += 1

signal = Signal()
signal.act()
signal.turn = False
signal.act()
signal.turn = True
signal.act()`,
    generation: generation.objects,
  },
  pythonChallengeII2CombinedAllowance: {
    title: '引数から決まる残り回数',
    program: `class Allowance:
    def __init__(self, base, extra):
        self.t = Turtle(<2-5>, <2-4>)
        self.left = base + extra

    def step(self):
        if self.left > 0:
            self.left -= 1
            self.t.後に戻る()

a = Allowance(1, 1)
a.step()
a.t.左を向く()
a.step()
a.step()
a.t.左を向く()
a.t.前に進む()`,
    generation: generation.objects,
  },
  pythonChallengeII2HandOver: {
    title: '次の亀へ引き継ぐ',
    program: `class Holder:
    def __init__(self, initial):
        self.t = initial

    def stroke(self):
        self.t.左を向く()
        self.t.前に進む()

a = Turtle(<4-6>, 4)
b = Turtle(1, <1-3>)
h = Holder(a)
h.stroke()
h.t = b
h.stroke()
a.右を向く()
a.前に進む()
h.stroke()`,
    generation: generation.objects,
  },
  pythonChallengeII2MarkAndChoose: {
    title: '数えてから向きを選ぶ',
    program: `class PairAction:
    def __init__(self):
        self.t = Turtle(<2-5>, <3-5>)
        self.count = 0

    def run(self):
        self.mark()
        self.choose()

    def mark(self):
        self.count += 1
        self.t.後に戻る()

    def choose(self):
        if self.count == 2:
            self.t.左を向く()
        else:
            self.t.右を向く()
        self.t.前に進む()

p = PairAction()
p.run()
p.run()
p.t.前に進む()
p.t.左を向く()`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
