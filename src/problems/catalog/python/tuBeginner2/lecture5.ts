import type { PythonProblem } from '../types';

export const lecture5: PythonProblem[] = [
  {
    id: 'pythonChallengeII5InheritedCount',
    title: '子が減らす親の回数',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
    def __init__(self):
        self.t = Turtle(4, 2)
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
  },
  {
    id: 'pythonChallengeII5SwappedOrder',
    title: '進んでから曲がる子',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
    def __init__(self, x):
        self.t = Turtle(x, 2)

    def act(self):
        self.t.左を向く()
        self.t.前に進む()

class Reverse(Base):
    def act(self):
        self.t.前に進む()
        self.t.左を向く()

a = Base(5)
b = Reverse(2)
a.act()
b.act()
b.act()
a.act()`,
  },
  {
    id: 'pythonChallengeII5StepBackAfter',
    title: '親の動きに一歩付け足す',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
    def __init__(self):
        self.t = Turtle(4, 2)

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
  },
  {
    id: 'pythonChallengeII5DoubledMode',
    title: '二倍して渡し、一つ減らす',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
    def __init__(self, value):
        self.t = Turtle(4, 2)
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
  },
  {
    id: 'pythonChallengeII5TwoUnits',
    title: '親のまとめ役が子を呼ぶ',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
    def __init__(self):
        self.t = Turtle(4, 3)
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
  },
  {
    id: 'pythonChallengeII5SelectedChild',
    title: '選び直すと動きも変わる',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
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
b = Left(5, 3)
selected = b
selected.act()
selected = a
selected.act()
selected = b
selected.act()
a.act()`,
  },
  {
    id: 'pythonChallengeII5PickFromChoices',
    title: 'リストの順番と動かす順番',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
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

a = Corner(4, 4)
b = Retreat(2, 4)
choices = [a, b]
first = choices[1]
second = choices[0]
first.act()
second.act()
first.act()`,
  },
  {
    id: 'pythonChallengeII5HalfOverridden',
    title: '後半だけを変えた子',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
    def __init__(self):
        self.t = Turtle(3, 1)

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
  },
  {
    id: 'pythonChallengeII5ThreeGenerations',
    title: '三世代の動きをつなげる',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
    def __init__(self):
        self.t = Turtle(4, 4)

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
  },
  {
    id: 'pythonChallengeII5EvenUsesParent',
    title: '偶数回だけ親の動き',
    courseId: 'tuBeginner2',
    lectureIndex: 4,
    python: `class Base:
    def __init__(self):
        self.t = Turtle(4, 2)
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
  },
];
