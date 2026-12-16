import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonException1: {
    title: '壁に着いたら左へ逃げる',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<1-7>, 0)

    def draw_line(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise RuntimeError("前に進めない！")
            self.t.前に進む()

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except Exception:
    m.t.左を向く()
    m.t.前に進む()`,
  },
  pythonException2: {
    title: '種類の違う例外は捕まらない',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<1-5>, 0)

    def draw_line(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise RuntimeError("前に進めない！")
            self.t.前に進む()

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except ZeroDivisionError:
    m.t.左を向く()
    m.t.前に進む()`,
  },
  pythonException3: {
    title: '右の壁で上へ逃げる',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(0, <1-6>)
        self.t.右を向く()

    def draw_line(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise RuntimeError("前に進めない！")
            self.t.前に進む()

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except Exception:
    m.t.左を向く()
    m.t.前に進む()
    m.t.右を向く()`,
  },
  pythonException4: {
    title: '捕まえてもう一度投げる',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<2-7>, 0)

    def draw_line(self):
        try:
            for i in range(4):
                if not self.t.前に進めるか():
                    raise RuntimeError("前に進めない！")
                self.t.前に進む()
        except RuntimeError:
            self.t.左を向く()
            raise  # 捕まえた例外をもう一度発生させる。

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except Exception:
    m.t.前に進む()
    m.t.左を向く()`,
  },
  pythonException5: {
    title: '最後まで投げ続ける',
    program: `class MyTurtle:
    def __init__(self):
        self.t = Turtle(<2-7>, 0)

    def draw_line(self):
        try:
            for i in range(4):
                if not self.t.前に進めるか():
                    raise RuntimeError("前に進めない！")
                self.t.前に進む()
        except RuntimeError:
            self.t.左を向く()
            raise  # 捕まえた例外をもう一度発生させる。

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except RuntimeError:
    m.t.前に進む()
    m.t.前に進む()
    raise  # 捕まえた例外をもう一度発生させる。`,
  },
  pythonCustomException1: {
    title: '自分で決めた名前の例外',
    program: `class OutOfBoardError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(<2-7>, 0)

    def draw_line(self):
        try:
            for i in range(4):
                if not self.t.前に進めるか():
                    raise OutOfBoardError()
                self.t.前に進む()
        except OutOfBoardError:
            self.t.左を向く()
            self.t.前に進む()

m = MyTurtle()
m.draw_line()
m.draw_line()`,
  },
  pythonCustomException2: {
    title: '呼び出した側で受け止める',
    program: `class OutOfBoardError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(0, <2-7>)
        self.t.右を向く()

    def draw_line(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise OutOfBoardError()
            self.t.前に進む()

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except OutOfBoardError:
    m.t.右を向く()
    m.t.前に進む()`,
  },
  pythonCustomException3: {
    title: '塗られたマスか盤の外か',
    program: `class OutOfBoardError(Exception):
    pass

class ColoredError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(<2-6>, <0-3>)

    def draw_square(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise OutOfBoardError()
            if self.t.前のマスが塗られているか():
                raise ColoredError()
            self.t.前に進む()
            self.t.左を向く()

m = MyTurtle()
try:
    m.draw_square()
except OutOfBoardError:
    m.t.左を向く()
    m.t.前に進む()
except ColoredError:
    m.t.後に戻る()
    m.t.右を向く()`,
  },
  pythonCustomException4: {
    title: '左の壁で止まる四角',
    program: `class OutOfBoardError(Exception):
    pass

class ColoredError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(1, <0-5>)

    def draw_square(self):
        for i in range(4):
            for j in range(2):
                if not self.t.前に進めるか():
                    raise OutOfBoardError()
                if self.t.前のマスが塗られているか():
                    raise ColoredError()
                self.t.前に進む()
            self.t.左を向く()

m = MyTurtle()
try:
    m.draw_square()
except Exception:
    m.t.左を向く()
    m.t.前に進む()
    m.t.右を向く()`,
  },
  pythonCustomException5: {
    title: '大きくなる四角と二つの例外',
    program: `class OutOfBoardError(Exception):
    pass

class ColoredError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(<1-4>, 5)

    def draw_square(self, size):
        for i in range(4):
            for j in range(size):
                if not self.t.前に進めるか():
                    raise OutOfBoardError()
                if self.t.前のマスが塗られているか():
                    raise ColoredError()
                self.t.前に進む()
            self.t.左を向く()

m = MyTurtle()
for n in range(3):
    try:
        m.draw_square(n + 1)
    except OutOfBoardError:
        m.t.左を向く()
        m.t.左を向く()
    except ColoredError:
        m.t.前に進む()
        m.t.前に進む()`,
  },
  pythonChallengeII7RejectedRetreat: {
    title: '零歩の後退は断られる',
    program: `def retreat(t, count):
    if count <= 0:
        raise ValueError()
    for i in range(count):
        t.後に戻る()

t = Turtle(<3-6>, 5)
try:
    retreat(t, 0)
    t.右を向く()
except ValueError:
    t.左を向く()
    t.前に進む()
retreat(t, 2)
t.右を向く()
t.前に進む()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7StoppedPartway: {
    title: '一歩下がってから失敗',
    program: `def risky(t, count):
    t.後に戻る()
    if count == 3:
        raise RuntimeError()
    t.右を向く()

t = Turtle(<3-6>, 4)
try:
    risky(t, 3)
    t.前に進む()
except RuntimeError:
    t.左を向く()
    t.前に進む()
t.右を向く()
t.前に進む()
t.後に戻る()
t.左を向く()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7UnreachedLines: {
    title: '飛ばされる残りの命令',
    program: `def check(value):
    if value < 3:
        raise ValueError()

t = Turtle(<4-7>, 4)
stock = 3
try:
    t.後に戻る()
    stock -= 1
    check(stock)
    t.右を向く()
    t.前に進む()
except ValueError:
    t.左を向く()
    t.前に進む()
t.右を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7HandledInside: {
    title: '失敗を中で片付ける関数',
    program: `def visit(t, value):
    try:
        t.前に進む()
        if value == 1:
            raise RuntimeError()
        t.左を向く()
    except RuntimeError:
        t.右を向く()
        t.後に戻る()

t = Turtle(<4-7>, 1)
visit(t, 0)
t.前に進む()
visit(t, 1)
t.左を向く()
t.前に進む()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7PassItOn: {
    title: '片付けてから上に伝える',
    program: `def inner(t, n):
    try:
        t.後に戻る()
        if n == 0:
            raise ValueError()
    except ValueError:
        t.左を向く()
        raise

t = Turtle(<4-7>, 3)
try:
    inner(t, 0)
    t.右を向く()
except ValueError:
    t.前に進む()
    t.前に進む()
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7EmptyOrder: {
    title: '二回目の注文が空',
    program: `class EmptyOrderError(Exception):
    pass

def request(t, amount):
    if amount == 0:
        raise EmptyOrderError()
    t.後に戻る()
    t.後に戻る()

t = Turtle(<3-6>, 5)
try:
    request(t, 2)
    request(t, 0)
    t.前に進む()
except EmptyOrderError:
    t.左を向く()
    t.前に進む()
t.右を向く()
t.前に進む()
t.左を向く()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7OutOfStock: {
    title: '在庫が切れるまで進む',
    program: `class NoStockError(Exception):
    pass

def check(stock):
    if stock < 1:
        raise NoStockError()

t = Turtle(<3-6>, 1)
stock = 2
try:
    for i in range(5):
        check(stock)
        t.前に進む()
        stock -= 1
except NoStockError:
    t.左を向く()
    t.前に進む()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7TurnOnOdd: {
    title: '奇数の回だけ例外',
    program: `class SkippedError(Exception):
    pass

def check(n):
    if n % 2 == 1:
        raise SkippedError()

t = Turtle(<4-7>, 1)
for i in range(4):
    try:
        check(i)
        t.前に進む()
    except SkippedError:
        t.左を向く()
t.後に戻る()
t.右を向く()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7LeaveLoop: {
    title: '三歩下がったところで終わり',
    program: `class ArrivedError(Exception):
    pass

def check(n):
    if n == 2:
        raise ArrivedError()

t = Turtle(<4-7>, 6)
try:
    for i in range(5):
        t.後に戻る()
        check(i)
except ArrivedError:
    t.左を向く()
    t.前に進む()
t.右を向く()
t.前に進む()`,
    generation: generation.exceptions,
  },
  pythonChallengeII7RenamedError: {
    title: '名前を付け替えて投げる',
    program: `class RouteAlert(Exception):
    pass

def convert(t, n):
    try:
        t.前に進む()
        if n == 1:
            raise ValueError()
    except ValueError:
        t.左を向く()
        raise RouteAlert()

t = Turtle(<3-6>, 1)
try:
    convert(t, 1)
    t.後に戻る()
except RouteAlert:
    t.前に進む()
    t.右を向く()
    t.前に進む()
t.後に戻る()
t.左を向く()
t.前に進む()`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
