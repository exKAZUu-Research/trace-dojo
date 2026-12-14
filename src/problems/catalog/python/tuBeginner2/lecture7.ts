import type { PythonProblem } from '../types';

export const lecture7: PythonProblem[] = [
  {
    id: 'pythonChallengeII7RejectedRetreat',
    title: '零歩の後退は断られる',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `def retreat(t, count):
    if count <= 0:
        raise ValueError()
    for i in range(count):
        t.後に戻る()

t = Turtle(4, 5)
try:
    retreat(t, 0)
    t.右を向く()
except ValueError:
    t.左を向く()
    t.前に進む()
retreat(t, 2)
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeII7StoppedPartway',
    title: '一歩下がってから失敗',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `def risky(t, count):
    t.後に戻る()
    if count == 3:
        raise RuntimeError()
    t.右を向く()

t = Turtle(4, 4)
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
  },
  {
    id: 'pythonChallengeII7UnreachedLines',
    title: '飛ばされる残りの命令',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `def check(value):
    if value < 3:
        raise ValueError()

t = Turtle(5, 4)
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
  },
  {
    id: 'pythonChallengeII7HandledInside',
    title: '失敗を中で片付ける関数',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `def visit(t, value):
    try:
        t.前に進む()
        if value == 1:
            raise RuntimeError()
        t.左を向く()
    except RuntimeError:
        t.右を向く()
        t.後に戻る()

t = Turtle(5, 1)
visit(t, 0)
t.前に進む()
visit(t, 1)
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeII7PassItOn',
    title: '片付けてから上に伝える',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `def inner(t, n):
    try:
        t.後に戻る()
        if n == 0:
            raise ValueError()
    except ValueError:
        t.左を向く()
        raise

t = Turtle(5, 3)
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
  },
  {
    id: 'pythonChallengeII7EmptyOrder',
    title: '二回目の注文が空',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `class EmptyOrderError(Exception):
    pass

def request(t, amount):
    if amount == 0:
        raise EmptyOrderError()
    t.後に戻る()
    t.後に戻る()

t = Turtle(4, 5)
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
  },
  {
    id: 'pythonChallengeII7OutOfStock',
    title: '在庫が切れるまで進む',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `class NoStockError(Exception):
    pass

def check(stock):
    if stock < 1:
        raise NoStockError()

t = Turtle(4, 1)
stock = 2
try:
    for i in range(5):
        check(stock)
        t.前に進む()
        stock -= 1
except NoStockError:
    t.左を向く()
    t.前に進む()`,
  },
  {
    id: 'pythonChallengeII7TurnOnOdd',
    title: '奇数の回だけ例外',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `class SkippedError(Exception):
    pass

def check(n):
    if n % 2 == 1:
        raise SkippedError()

t = Turtle(5, 1)
for i in range(4):
    try:
        check(i)
        t.前に進む()
    except SkippedError:
        t.左を向く()
t.後に戻る()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeII7LeaveLoop',
    title: '三歩下がったところで終わり',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `class ArrivedError(Exception):
    pass

def check(n):
    if n == 2:
        raise ArrivedError()

t = Turtle(5, 6)
try:
    for i in range(5):
        t.後に戻る()
        check(i)
except ArrivedError:
    t.左を向く()
    t.前に進む()
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeII7RenamedError',
    title: '名前を付け替えて投げる',
    courseId: 'tuBeginner2',
    lectureIndex: 6,
    python: `class RouteAlert(Exception):
    pass

def convert(t, n):
    try:
        t.前に進む()
        if n == 1:
            raise ValueError()
    except ValueError:
        t.左を向く()
        raise RouteAlert()

t = Turtle(4, 1)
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
  },
];
