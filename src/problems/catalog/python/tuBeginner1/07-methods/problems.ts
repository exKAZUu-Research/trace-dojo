import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonFunction1: {
    title: '関数を使おう(1)',
    program: `def 三歩前に進む(t):
    t.前に進む()
    t.前に進む()
    t.前に進む()

def 二歩前に進む(t):
    t.前に進む()
    t.前に進む()

t = Turtle(<3-6>, 1)
三歩前に進む(t)
t.左を向く()
二歩前に進む(t)`,
  },
  pythonFunction2: {
    title: '関数を使おう(2)',
    program: `def 後ろを向く(t):
    t.左を向く()
    t.左を向く()

def 二歩前に進む(t):
    t.前に進む()
    t.前に進む()

t = Turtle(<2-5>, 4)
後ろを向く(t)
二歩前に進む(t)
t.右を向く()`,
  },
  pythonFunction3: {
    title: '関数を使おう(3)',
    program: `def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

t = Turtle(<0-3>, 3)
N歩前に進む(t, 2)
t.右を向く()
N歩前に進む(t, <3-5>)`,
  },
  pythonFunction4: {
    title: '関数を使おう(4)',
    program: `def 二歩後に戻る(t):
    t.後に戻る()
    t.後に戻る()

def 四歩後に戻る(t):
    二歩後に戻る(t)
    二歩後に戻る(t)

t = Turtle(<1-4>, 6)
四歩後に戻る(t)
t.左を向く()
二歩後に戻る(t)`,
  },
  pythonFunction5: {
    title: '関数を使おう(5)',
    program: `def コの字を描く(t):
    for i in range(3):
        t.前に進む()
        t.左を向く()

t = Turtle(<2-5>, 1)
コの字を描く(t)
t.前に進む()
t.前に進む()
コの字を描く(t)`,
  },
  pythonReturn1: {
    title: 'return文を使おう(1)',
    program: `def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

def 三を足す(a):
    return a + 3

t = Turtle(<4-7>, 0)
x = 三を足す(<1-3>)
N歩前に進む(t, x)`,
  },
  pythonReturn2: {
    title: 'return文を使おう(2)',
    program: `def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

def 半分にする(a):
    return a // 2

t = Turtle(<0-2>, <0-3>)
x = 半分にする(<6-10>)
N歩前に進む(t, x)
t.右を向く()
x = 半分にする(x + 7)
N歩前に進む(t, x)`,
  },
  pythonReturn3: {
    title: 'return文を使おう(3)',
    program: `def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

def 差を求める(a, b):
    return a - b

t = Turtle(<4-7>, 1)
N歩前に進む(t, 差を求める(5, 2))
t.左を向く()
N歩前に進む(t, 差を求める(4, 1))`,
  },
  pythonReturn4: {
    title: 'return文を使おう(4)',
    program: `def 二歩前に進む(t):
    t.前に進む()
    t.前に進む()

def 三の倍数か(a):
    return a % 3 == 0

t = Turtle(<0-3>, 1)
for i in range(<3-5>):
    if 三の倍数か(i):
        二歩前に進む(t)
        t.左を向く()
    else:
        t.右を向く()
        二歩前に進む(t)`,
  },
  pythonReturn5: {
    title: 'return文を使おう(5)',
    program: `def 二歩前に進む(t):
    t.前に進む()
    t.前に進む()

def 大きいか(a, b):
    return a > b

t = Turtle(<0-4>, 0)
for i in range(3):
    for j in range(3):
        if 大きいか(i, j):
            t.右を向く()
        else:
            二歩前に進む(t)
    t.右を向く()`,
  },
  pythonChallengeI7ArgumentCopy: {
    title: '関数の中で増やした数',
    program: `def advance(t, n):
    n += 1
    for j in range(n):
        t.前に進む()

t = Turtle(<2-6>, 1)
n = 1
advance(t, n)
for i in range(n):
    t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()
t.右を向く()`,
    generation: generation.methods,
  },
  pythonChallengeI7CornerTwice: {
    title: '二度呼ばれる関数',
    program: `def corner(t):
    t.左を向く()
    t.前に進む()
    t.前に進む()
    t.後に戻る()

t = Turtle(<2-6>, 2)
corner(t)
t.前に進む()
corner(t)
t.後に戻る()`,
    generation: generation.methods,
  },
  pythonChallengeI7LeftOver: {
    title: '使い残しを受け取る',
    program: `def consume(t, budget):
    t.後に戻る()
    budget -= 2
    return budget

t = Turtle(<2-6>, 5)
remaining = consume(t, 4)
t.左を向く()
for i in range(remaining):
    t.前に進む()
t.右を向く()`,
    generation: generation.methods,
  },
  pythonChallengeI7NothingHappens: {
    title: '何もせずに戻る関数',
    program: `def guarded(t, enabled):
    if enabled == 0:
        return
    t.前に進む()
    t.右を向く()
    t.前に進む()

t = Turtle(<2-6>, 3)
guarded(t, 0)
t.左を向く()
guarded(t, 1)
t.右を向く()
t.前に進む()
t.左を向く()`,
    generation: generation.methods,
  },
  pythonChallengeI7DivideOrder: {
    title: '割られる数と割る数',
    program: `def quotient(a, b):
    result = a // b
    return result

x = quotient(9, <2-6>)
y = quotient(x, 3)
t = Turtle(x, y)
t.前に進む()
t.右を向く()
t.前に進む()
t.左を向く()
t.前に進む()`,
    generation: generation.methods,
  },
  pythonChallengeI7CallInCall: {
    title: '関数の中で回数を決める',
    program: `def increase(n):
    return n + 1

def travel(t, request):
    count = increase(request)
    for i in range(count):
        t.後に戻る()

t = Turtle(<2-6>, 5)
travel(t, 2)
t.左を向く()
t.前に進む()
t.右を向く()`,
    generation: generation.methods,
  },
  pythonChallengeI7StopHalfway: {
    title: '途中で切り上げる関数',
    program: `def visit(t, n):
    t.後に戻る()
    if n == 2:
        return
    t.右を向く()
    t.後に戻る()
    t.前に進む()

t = Turtle(<1-5>, 4)
visit(t, 2)
t.左を向く()
visit(t, 1)
t.前に進む()
t.右を向く()`,
    generation: generation.methods,
  },
  pythonChallengeI7SameName: {
    title: '外と中の同じ名前',
    program: `def walk(t):
    count = 3
    for j in range(count):
        t.前に進む()

t = Turtle(<3-7>, 1)
count = 1
walk(t)
t.左を向く()
for i in range(count):
    t.前に進む()
t.前に進む()
t.右を向く()`,
    generation: generation.methods,
  },
  pythonChallengeI7FarEnough: {
    title: '超えたかどうかを返す',
    program: `def is_over(value, limit):
    return value > limit

t = Turtle(<1-5>, 5)
for i in range(1, 4):
    over = is_over(i, 2)
    if over:
        t.左を向く()
    else:
        t.後に戻る()
t.前に進む()
t.左を向く()`,
    generation: generation.methods,
  },
  pythonChallengeI7DoubledAgain: {
    title: '戻り値をもう一度渡す',
    program: `def double(n):
    result = n * 2
    return result

t = Turtle(<1-5>, 6)
count = double(1)
count = double(count)
for i in range(count):
    t.後に戻る()
t.右を向く()`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
