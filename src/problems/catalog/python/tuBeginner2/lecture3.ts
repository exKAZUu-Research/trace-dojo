import type { PythonProblem } from '../types';

export const lecture3: PythonProblem[] = [
  {
    id: 'pythonChallengeII3OnlyOneToThree',
    title: '一から三だけ受け付ける',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Gate:
    def __init__(self):
        self._t = Turtle(4, 4)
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
  },
  {
    id: 'pythonChallengeII3Wallet',
    title: '足りないときは進めない',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Wallet:
    def __init__(self):
        self._t = Turtle(4, 2)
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
  },
  {
    id: 'pythonChallengeII3FlipDirection',
    title: '曲がる向きを反転させる',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Switch:
    def __init__(self):
        self._t = Turtle(3, 3)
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
  },
  {
    id: 'pythonChallengeII3ResetOnlyCount',
    title: '回数だけを初めに戻す',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Pulse:
    def __init__(self):
        self._t = Turtle(4, 1)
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
  },
  {
    id: 'pythonChallengeII3OldReading',
    title: '前に読み取った数と比べる',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Meter:
    def __init__(self):
        self._t = Turtle(3, 4)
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
  },
  {
    id: 'pythonChallengeII3TakeAndReturn',
    title: '全部引き出して戻す',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Purse:
    def __init__(self):
        self._t = Turtle(4, 2)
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
  },
  {
    id: 'pythonChallengeII3NarrowOrWide',
    title: '縦長のときだけ曲がる',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Frame:
    def __init__(self):
        self._t = Turtle(4, 3)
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
  },
  {
    id: 'pythonChallengeII3EveryThird',
    title: '三回たまると動く',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Collector:
    def __init__(self):
        self._t = Turtle(3, 3)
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
  },
  {
    id: 'pythonChallengeII3LowestLevel',
    title: '一番下の目盛りで曲がる',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Dial:
    def __init__(self):
        self._t = Turtle(4, 2)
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
  },
  {
    id: 'pythonChallengeII3CountdownTicket',
    title: '番号を渡してから減らす',
    courseId: 'tuBeginner2',
    lectureIndex: 2,
    python: `class Ticket:
    def __init__(self):
        self._t = Turtle(4, 4)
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
  },
];
