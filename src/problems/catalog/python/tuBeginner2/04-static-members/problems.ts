import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonStaticMethod1: {
    title: '作らずに呼べるメソッド',
    program: `class Controller:
    @staticmethod
    def move_back_two_steps(t):
        t.後に戻る()
        t.後に戻る()

t1 = Turtle(<4-7>, 5)
Controller.move_back_two_steps(t1)
t2 = Turtle(<1-4>, 3)
Controller.move_back_two_steps(t2)`,
  },
  pythonStaticMethod2: {
    title: '二匹に同じ曲がり方を',
    program: `class Controller:
    @staticmethod
    def turn_and_move(t):
        t.左を向く()
        t.前に進む()

t1 = Turtle(<1-4>, 1)
t2 = Turtle(<3-6>, 5)
Controller.turn_and_move(t1)
Controller.turn_and_move(t2)
t2.前に進む()`,
  },
  pythonStaticMethod3: {
    title: '三匹が描くかぎ形',
    program: `class Controller:
    @staticmethod
    def draw_hook(t):
        t.前に進む()
        t.右を向く()
        t.前に進む()

t1 = Turtle(<0-3>, 3)
Controller.draw_hook(t1)
t2 = Turtle(<2-5>, 1)
t3 = Turtle(5, 4)
Controller.draw_hook(t2)
Controller.draw_hook(t3)`,
  },
  pythonStaticMethod4: {
    title: '三つの大きさの四角',
    program: `class Controller:
    @staticmethod
    def draw_square(t, size):
        for i in range(4):
            Controller.draw_line(t, size - 1)
            t.左を向く()

    @staticmethod
    def draw_line(t, n):
        for i in range(n):
            t.前に進む()

t1 = Turtle(6, 0)
t2 = Turtle(2, <2-5>)
Controller.draw_square(t1, 4)
t3 = Turtle(<4-7>, 5)
Controller.draw_square(t2, 3)
Controller.draw_square(t3, 2)`,
  },
  pythonClassVariable1: {
    title: '全員の歩数を数える',
    program: `class Controller:
    step_count = 0

    @staticmethod
    def turn_and_move(t):
        t.左を向く()
        t.前に進む()
        Controller.step_count += 1
        t.前に進む()
        Controller.step_count += 1

t1 = Turtle(<4-7>, 4)
Controller.turn_and_move(t1)
t2 = Turtle(<2-5>, 2)
Controller.turn_and_move(t2)
count = Controller.step_count`,
  },
  pythonClassVariable2: {
    title: '設定を変えると全員が変わる',
    program: `class Settings:
    speed = 1

class MyTurtle:
    def __init__(self, x):
        self._t = Turtle(x, 1)

    def move_forward(self):
        for i in range(Settings.speed):
            self._t.前に進む()

t1 = MyTurtle(<0-3>)
t1.move_forward()
Settings.speed = <2-5>
t2 = MyTurtle(4)
t1.move_forward()
t2.move_forward()`,
  },
  pythonClassVariable3: {
    title: '線と四角で共有する長さ',
    program: `class Settings:
    speed = 2

class LineTurtle:
    def __init__(self):
        self._t = Turtle(<5-7>, 0)

    def draw_line(self):
        for i in range(Settings.speed):
            self._t.前に進む()

class SquareTurtle:
    def __init__(self):
        self._t = Turtle(<2-5>, 2)

    def draw_square(self):
        for i in range(4):
            for j in range(Settings.speed):
                self._t.前に進む()
            self._t.左を向く()

t1 = LineTurtle()
t2 = SquareTurtle()
t1.draw_line()
t2.draw_square()
Settings.speed = 3
t1.draw_line()`,
  },
  pythonClassVariable4: {
    title: '線を引くたびに伸びる長さ',
    program: `class Settings:
    speed = 2

class AcceleratedTurtle:
    def __init__(self):
        self._t = Turtle(<5-7>, 6)

    def draw_line(self):
        for i in range(Settings.speed):
            self._t.後に戻る()
        Settings.speed += 1

class SquareTurtle:
    def __init__(self):
        self._t = Turtle(<3-5>, <0-3>)

    def draw_square(self):
        for i in range(4):
            for j in range(Settings.speed):
                self._t.前に進む()
            self._t.左を向く()

t1 = AcceleratedTurtle()
t2 = SquareTurtle()
t1.draw_line()
t2.draw_square()
Settings.speed = 1
t1.draw_line()`,
  },
  pythonClassVariable5: {
    title: '追い風がやむとき',
    program: `class Settings:
    additional_speed = 1

class SlowTurtle:
    def __init__(self):
        self._t = Turtle(<0-3>, 1)
        self._base = 1

    def move_forward(self):
        for i in range(self._base + Settings.additional_speed):
            self._t.前に進む()

class FastTurtle:
    def __init__(self):
        self._t = Turtle(<3-6>, 0)
        self._base = 2

    def move_forward(self):
        for i in range(self._base + Settings.additional_speed):
            self._t.前に進む()

t1 = SlowTurtle()
t2 = FastTurtle()
t1.move_forward()
t2.move_forward()
Settings.additional_speed -= 1
t1.move_forward()
t2.move_forward()`,
  },
  pythonClassVariable6: {
    title: '自分の速さと共通の速さ',
    program: `class Settings:
    additional_speed = 0

class MyTurtle:
    def __init__(self, x, y):
        self._t = Turtle(x, y)
        self.base = 1

    def move_forward(self):
        for i in range(self.base + Settings.additional_speed):
            self._t.前に進む()

t1 = MyTurtle(<1-4>, 1)
t2 = MyTurtle(<4-7>, 1)
t1.move_forward()
t2.move_forward()
t2.base += 1
Settings.additional_speed += 1
t1.move_forward()
t2.move_forward()`,
  },
  pythonChallengeII4CountOfCreated: {
    title: '一匹だけの間は曲がる',
    program: `class Shared:
    total = 0

    def __init__(self, x):
        self.t = Turtle(x, <3-5>)
        Shared.total += 1

    def mark(self):
        if Shared.total == 1:
            self.t.左を向く()
        self.t.前に進む()

a = Shared(<2-4>)
a.mark()
b = Shared(<4-6>)
a.mark()
b.mark()
b.t.右を向く()
b.t.前に進む()
a.t.左を向く()`,
    generation: generation.modifiers,
  },
  pythonChallengeII4CommonTickets: {
    title: '三枚の切符を分け合う',
    program: `class Shared:
    left = 3

    def __init__(self, x):
        self.t = Turtle(x, <1-3>)
        self.t.左を向く()

    def use(self):
        if Shared.left > 0:
            self.t.前に進む()
            Shared.left -= 1
        self.t.右を向く()

a = Shared(<2-4>)
b = Shared(<5-7>)
a.use()
b.use()
b.use()
a.use()`,
    generation: generation.modifiers,
  },
  pythonChallengeII4ModeAtCreation: {
    title: '作られた時の設定を覚える',
    program: `class Shared:
    default_mode = 2

    def __init__(self, x):
        self.t = Turtle(x, <3-5>)
        self.mode = Shared.default_mode

    def move(self):
        if self.mode == 1:
            self.t.右を向く()
        else:
            self.t.左を向く()
        self.t.前に進む()

a = Shared(<4-6>)
Shared.default_mode = 1
b = Shared(<1-3>)
a.move()
a.move()
b.move()`,
    generation: generation.modifiers,
  },
  pythonChallengeII4ResetForAll: {
    title: '全員分の回数を戻す',
    program: `class Shared:
    count = 0

    def __init__(self, x):
        self.t = Turtle(x, <2-4>)
        self.t.左を向く()

    @staticmethod
    def reset():
        Shared.count = 0

    def act(self):
        Shared.count += 1
        if Shared.count == 2:
            self.t.右を向く()
        self.t.前に進む()

a = Shared(<2-4>)
b = Shared(<5-7>)
a.act()
b.act()
Shared.reset()
a.act()
b.t.左を向く()`,
    generation: generation.modifiers,
  },
  pythonChallengeII4MeetAndPart: {
    title: '二匹を渡す順番',
    program: `class Utility:
    @staticmethod
    def cross(first, second):
        first.左を向く()
        second.右を向く()
        first.前に進む()
        second.前に進む()

a = Turtle(<4-6>, 4)
b = Turtle(1, <1-3>)
Utility.cross(a, b)
a.後に戻る()
b.前に進む()
Utility.cross(b, a)`,
    generation: generation.modifiers,
  },
  pythonChallengeII4FlippedByOther: {
    title: '相手が変えた向きで曲がる',
    program: `class Shared:
    left = True

    def __init__(self, x):
        self.t = Turtle(x, <2-4>)
        self.t.後に戻る()

    def flip(self):
        Shared.left = not Shared.left

    def move(self):
        if Shared.left:
            self.t.左を向く()
        else:
            self.t.右を向く()
        self.t.前に進む()

a = Shared(<3-5>)
b = Shared(<0-2>)
a.flip()
a.move()
b.move()
b.flip()
a.move()`,
    generation: generation.modifiers,
  },
  pythonChallengeII4OwnAndTotal: {
    title: '自分の回数と全体の回数',
    program: `class Shared:
    total = 0

    def __init__(self, x):
        self.t = Turtle(x, <1-3>)
        self.own = 0

    def act(self):
        self.own += 1
        Shared.total += 1
        if self.own < Shared.total:
            self.t.左を向く()
        self.t.前に進む()

a = Shared(<1-3>)
b = Shared(<4-6>)
a.act()
a.act()
b.act()`,
    generation: generation.modifiers,
  },
  pythonChallengeII4ShiftedOrigin: {
    title: 'ずらす幅が変わる出発点',
    program: `class Offset:
    shift = 3

    @staticmethod
    def position(origin):
        return origin - Offset.shift

first = Offset.position(<4-6>)
a = Turtle(first, <3-5>)
Offset.shift = 1
second = Offset.position(<4-6>)
b = Turtle(second, 4)
a.後に戻る()
b.右を向く()
b.前に進む()
a.右を向く()
a.前に進む()
b.左を向く()
b.前に進む()`,
    generation: generation.modifiers,
  },
  pythonChallengeII4SerialNumber: {
    title: '作られた順の番号',
    program: `class Shared:
    sequence = 1

    def __init__(self, x):
        self.t = Turtle(x, <2-4>)
        self.number = Shared.sequence
        Shared.sequence += 1

    def mark(self):
        if self.number == 2:
            self.t.右を向く()
        else:
            self.t.左を向く()
        self.t.前に進む()

a = Shared(<4-6>)
b = Shared(<0-2>)
b.mark()
a.mark()
b.mark()`,
    generation: generation.modifiers,
  },
  pythonChallengeII4BeforeDecrement: {
    title: '減る前に控えた値',
    program: `class Shared:
    count = 3

    def __init__(self, x):
        self.t = Turtle(x, <2-5>)
        self.t.左を向く()

    @staticmethod
    def decrement():
        Shared.count -= 1

    def compare(self, old):
        if old > Shared.count:
            self.t.右を向く()
        self.t.前に進む()

a = Shared(<2-5>)
b = Shared(6)
saved = Shared.count
Shared.decrement()
b.compare(Shared.count)
a.compare(saved)
Shared.decrement()
a.compare(saved)`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
