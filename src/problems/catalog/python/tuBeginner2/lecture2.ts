import type { PythonProblem } from '../types';

export const lecture2: PythonProblem[] = [
  {
    id: 'pythonChallengeII2LimitedRetreat',
    title: '戻れる回数は二回まで',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Budget:
    def __init__(self, amount):
        self.t = Turtle(4, 4)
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
  },
  {
    id: 'pythonChallengeII2ReadyToGo',
    title: '作られた時点で一歩進む',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Compass:
    def __init__(self, x, y):
        self.t = Turtle(x, y)
        self.t.左を向く()
        self.t.前に進む()

    def advance(self):
        self.t.前に進む()
        self.t.右を向く()

c = Compass(5, 2)
c.advance()
c.t.右を向く()
c.advance()
c.t.後に戻る()
c.advance()`,
  },
  {
    id: 'pythonChallengeII2SeparateCounts',
    title: '三回目で曲がる亀',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Counter:
    def __init__(self, x):
        self.t = Turtle(x, 5)
        self.count = 0

    def tick(self):
        self.count += 1
        if self.count == 3:
            self.t.左を向く()
        self.t.後に戻る()

a = Counter(2)
b = Counter(5)
a.tick()
a.tick()
b.tick()
a.tick()
b.t.左を向く()`,
  },
  {
    id: 'pythonChallengeII2SizeAndSelfSize',
    title: 'size と self.size',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Memory:
    def __init__(self, size):
        self.t = Turtle(4, 2)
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
  },
  {
    id: 'pythonChallengeII2BorrowedTurtle',
    title: '同じ亀を内と外から操る',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Partner:
    def __init__(self, source):
        self.partner = source

    def corner(self):
        self.partner.左を向く()
        self.partner.前に進む()
        self.partner.右を向く()

t = Turtle(4, 3)
p = Partner(t)
t.後に戻る()
p.corner()
t.前に進む()
p.corner()
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeII2OneCallLate',
    title: '一回遅れで動く亀',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Delayed:
    def __init__(self):
        self.t = Turtle(4, 4)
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
  },
  {
    id: 'pythonChallengeII2TurnSwitch',
    title: '曲がるかどうかのスイッチ',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Signal:
    def __init__(self):
        self.t = Turtle(4, 2)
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
  },
  {
    id: 'pythonChallengeII2CombinedAllowance',
    title: '二つの引数を足した回数',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Allowance:
    def __init__(self, base, extra):
        self.t = Turtle(3, 3)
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
  },
  {
    id: 'pythonChallengeII2HandOver',
    title: '次の亀へ引き継ぐ',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class Holder:
    def __init__(self, initial):
        self.t = initial

    def stroke(self):
        self.t.左を向く()
        self.t.前に進む()

a = Turtle(5, 4)
b = Turtle(1, 1)
h = Holder(a)
h.stroke()
h.t = b
h.stroke()
a.右を向く()
a.前に進む()
h.stroke()`,
  },
  {
    id: 'pythonChallengeII2MarkAndChoose',
    title: '数えてから向きを選ぶ',
    courseId: 'tuBeginner2',
    lectureIndex: 1,
    python: `class PairAction:
    def __init__(self):
        self.t = Turtle(3, 4)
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
  },
];
