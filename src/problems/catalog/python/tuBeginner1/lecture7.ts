import type { PythonProblem } from '../types';

export const lecture7: PythonProblem[] = [
  {
    id: 'pythonChallengeI7ArgumentCopy',
    title: '関数の中で増やした数',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def advance(t, n):
    n += 1
    for j in range(n):
        t.前に進む()

t = Turtle(4, 1)
n = 1
advance(t, n)
for i in range(n):
    t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI7CornerTwice',
    title: '二度呼ばれる曲がり角',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def corner(t):
    t.左を向く()
    t.前に進む()
    t.前に進む()
    t.後に戻る()

t = Turtle(4, 2)
corner(t)
t.前に進む()
corner(t)
t.後に戻る()`,
  },
  {
    id: 'pythonChallengeI7LeftOver',
    title: '使い残しを受け取る',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def consume(t, budget):
    t.後に戻る()
    budget -= 2
    return budget

t = Turtle(3, 5)
remaining = consume(t, 4)
t.左を向く()
for i in range(remaining):
    t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI7NothingHappens',
    title: '何もせずに戻る関数',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def guarded(t, enabled):
    if enabled == 0:
        return
    t.前に進む()
    t.右を向く()
    t.前に進む()

t = Turtle(3, 3)
guarded(t, 0)
t.左を向く()
guarded(t, 1)
t.右を向く()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI7DivideOrder',
    title: '割られる数と割る数',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def quotient(a, b):
    result = a // b
    return result

x = quotient(9, 2)
y = quotient(x, 3)
t = Turtle(x, y)
t.前に進む()
t.右を向く()
t.前に進む()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI7CallInCall',
    title: '関数の中で回数を決める',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def increase(n):
    return n + 1

def travel(t, request):
    count = increase(request)
    for i in range(count):
        t.後に戻る()

t = Turtle(4, 5)
travel(t, 2)
t.左を向く()
t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI7StopHalfway',
    title: '途中で切り上げる関数',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def visit(t, n):
    t.後に戻る()
    if n == 2:
        return
    t.右を向く()
    t.後に戻る()
    t.前に進む()

t = Turtle(3, 4)
visit(t, 2)
t.左を向く()
visit(t, 1)
t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI7SameName',
    title: '外と中の同じ名前',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def walk(t):
    count = 3
    for j in range(count):
        t.前に進む()

t = Turtle(5, 1)
count = 1
walk(t)
t.左を向く()
for i in range(count):
    t.前に進む()
t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI7FarEnough',
    title: '超えたかどうかを返す',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def is_over(value, limit):
    return value > limit

t = Turtle(4, 5)
for i in range(1, 4):
    over = is_over(i, 2)
    if over:
        t.左を向く()
    else:
        t.後に戻る()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI7DoubledAgain',
    title: '二倍の結果をもう一度',
    courseId: 'tuBeginner1',
    lectureIndex: 6,
    python: `def double(n):
    result = n * 2
    return result

t = Turtle(2, 6)
count = double(1)
count = double(count)
for i in range(count):
    t.後に戻る()
t.右を向く()`,
  },
];
