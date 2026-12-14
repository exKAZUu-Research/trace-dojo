import type { PythonProblem } from '../types';

export const lecture6: PythonProblem[] = [
  {
    id: 'pythonChallengeII6OmittedAmount',
    title: '省くと覚えた値を使う',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Dial:
    def __init__(self):
        self.t = Turtle(4, 4)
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
  },
  {
    id: 'pythonChallengeII6NamedSettings',
    title: '名前を付けて渡す設定',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Dial:
    def __init__(self):
        self.t = Turtle(3, 3)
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
  },
  {
    id: 'pythonChallengeII6SecondIsOptional',
    title: '二つ目は渡さなくてもよい',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Dial:
    def __init__(self):
        self.t = Turtle(4, 3)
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
  },
  {
    id: 'pythonChallengeII6GivenOrSaved',
    title: '渡した亀か、預けた亀か',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Dial:
    def __init__(self, initial):
        self.saved = initial

    def draw(self, target=None):
        if target is None:
            target = self.saved
        target.左を向く()
        target.前に進む()

a = Turtle(5, 3)
b = Turtle(2, 1)
d = Dial(a)
d.draw(b)
d.draw()
b.後に戻る()
d.draw()`,
  },
  {
    id: 'pythonChallengeII6CountAndTurn',
    title: '数も向きも一つの命令で',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Dial:
    def __init__(self):
        self.t = Turtle(2, 3)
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
  },
  {
    id: 'pythonChallengeII6ChildDefault',
    title: '子だけが省略できる引数',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Parent:
    def __init__(self):
        self.t = Turtle(4, 2)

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
  },
  {
    id: 'pythonChallengeII6ParentCallsChild',
    title: '親が省いた引数は子が決める',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Parent:
    def __init__(self):
        self.t = Turtle(1, 3)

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
  },
  {
    id: 'pythonChallengeII6SuperWithTwo',
    title: '省いたときだけ親に二を渡す',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Parent:
    def __init__(self):
        self.t = Turtle(5, 2)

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
  },
  {
    id: 'pythonChallengeII6SumOfArguments',
    title: 'いくつ渡しても合計する',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Dial:
    def __init__(self):
        self.t = Turtle(4, 3)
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
  },
  {
    id: 'pythonChallengeII6AnyOrder',
    title: '名前で渡せば順番は自由',
    courseId: 'tuBeginner2',
    lectureIndex: 5,
    python: `class Order:
    @staticmethod
    def act(target, value=0):
        if value == 1:
            target.左を向く()
        target.前に進む()

a = Turtle(5, 3)
b = Turtle(4, 1)
Order.act(a, 1)
Order.act(value=1, target=b)
Order.act(b)
Order.act(target=a)
a.右を向く()
b.後に戻る()`,
  },
];
