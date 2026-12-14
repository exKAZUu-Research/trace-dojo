import type { PythonProblem } from '../types';

export const lecture4: PythonProblem[] = [
  {
    id: 'pythonChallengeII4CountOfCreated',
    title: '一匹だけの間は曲がる',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Shared:
    total = 0

    def __init__(self, x):
        self.t = Turtle(x, 4)
        Shared.total += 1

    def mark(self):
        if Shared.total == 1:
            self.t.左を向く()
        self.t.前に進む()

a = Shared(2)
a.mark()
b = Shared(5)
a.mark()
b.mark()
b.t.右を向く()
b.t.前に進む()
a.t.左を向く()`,
  },
  {
    id: 'pythonChallengeII4CommonTickets',
    title: '三枚の切符を分け合う',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Shared:
    left = 3

    def __init__(self, x):
        self.t = Turtle(x, 2)
        self.t.左を向く()

    def use(self):
        if Shared.left > 0:
            self.t.前に進む()
            Shared.left -= 1
        self.t.右を向く()

a = Shared(3)
b = Shared(6)
a.use()
b.use()
b.use()
a.use()`,
  },
  {
    id: 'pythonChallengeII4ModeAtCreation',
    title: '作られた時の設定を覚える',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Shared:
    default_mode = 2

    def __init__(self, x):
        self.t = Turtle(x, 4)
        self.mode = Shared.default_mode

    def move(self):
        if self.mode == 1:
            self.t.右を向く()
        else:
            self.t.左を向く()
        self.t.前に進む()

a = Shared(5)
Shared.default_mode = 1
b = Shared(1)
a.move()
a.move()
b.move()`,
  },
  {
    id: 'pythonChallengeII4ResetForAll',
    title: '全員分の回数を戻す',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Shared:
    count = 0

    def __init__(self, x):
        self.t = Turtle(x, 3)
        self.t.左を向く()

    @staticmethod
    def reset():
        Shared.count = 0

    def act(self):
        Shared.count += 1
        if Shared.count == 2:
            self.t.右を向く()
        self.t.前に進む()

a = Shared(3)
b = Shared(5)
a.act()
b.act()
Shared.reset()
a.act()
b.t.左を向く()`,
  },
  {
    id: 'pythonChallengeII4MeetAndPart',
    title: '二匹を渡す順番',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Utility:
    @staticmethod
    def cross(first, second):
        first.左を向く()
        second.右を向く()
        first.前に進む()
        second.前に進む()

a = Turtle(5, 4)
b = Turtle(1, 2)
Utility.cross(a, b)
a.後に戻る()
b.前に進む()
Utility.cross(b, a)`,
  },
  {
    id: 'pythonChallengeII4FlippedByOther',
    title: '相手が変えた向きで曲がる',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Shared:
    left = True

    def __init__(self, x):
        self.t = Turtle(x, 3)
        self.t.後に戻る()

    def flip(self):
        Shared.left = not Shared.left

    def move(self):
        if Shared.left:
            self.t.左を向く()
        else:
            self.t.右を向く()
        self.t.前に進む()

a = Shared(4)
b = Shared(1)
a.flip()
a.move()
b.move()
b.flip()
a.move()`,
  },
  {
    id: 'pythonChallengeII4OwnAndTotal',
    title: '自分の回数と全体の回数',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Shared:
    total = 0

    def __init__(self, x):
        self.t = Turtle(x, 2)
        self.own = 0

    def act(self):
        self.own += 1
        Shared.total += 1
        if self.own < Shared.total:
            self.t.左を向く()
        self.t.前に進む()

a = Shared(2)
b = Shared(5)
a.act()
a.act()
b.act()`,
  },
  {
    id: 'pythonChallengeII4ShiftedOrigin',
    title: 'ずらす幅が変わる出発点',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Offset:
    shift = 3

    @staticmethod
    def position(origin):
        return origin - Offset.shift

first = Offset.position(5)
a = Turtle(first, 4)
Offset.shift = 1
second = Offset.position(5)
b = Turtle(second, 4)
a.後に戻る()
b.右を向く()
b.前に進む()
a.右を向く()
a.前に進む()
b.左を向く()
b.前に進む()`,
  },
  {
    id: 'pythonChallengeII4SerialNumber',
    title: '作られた順の番号',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Shared:
    sequence = 1

    def __init__(self, x):
        self.t = Turtle(x, 3)
        self.number = Shared.sequence
        Shared.sequence += 1

    def mark(self):
        if self.number == 2:
            self.t.右を向く()
        else:
            self.t.左を向く()
        self.t.前に進む()

a = Shared(4)
b = Shared(1)
b.mark()
a.mark()
b.mark()`,
  },
  {
    id: 'pythonChallengeII4BeforeDecrement',
    title: '減る前に控えた値',
    courseId: 'tuBeginner2',
    lectureIndex: 3,
    python: `class Shared:
    count = 3

    def __init__(self, x):
        self.t = Turtle(x, 3)
        self.t.左を向く()

    @staticmethod
    def decrement():
        Shared.count -= 1

    def compare(self, old):
        if old > Shared.count:
            self.t.右を向く()
        self.t.前に進む()

a = Shared(4)
b = Shared(6)
saved = Shared.count
Shared.decrement()
b.compare(Shared.count)
a.compare(saved)
Shared.decrement()
a.compare(saved)`,
  },
];
