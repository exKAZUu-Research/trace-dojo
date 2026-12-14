import type { PythonProblem } from '../types';

export const lecture5: PythonProblem[] = [
  {
    id: 'pythonChallengeI5FirstTrueWins',
    title: '最初に成り立つ条件だけ',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `t = Turtle(4, 2)
for n in range(3, 0, -1):
    if n >= 2:
        t.前に進む()
    elif n >= 1:
        t.左を向く()
    else:
        t.後に戻る()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI5RisingCategories',
    title: '増えていく番号の三分岐',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `t = Turtle(3, 5)
for n in range(1, 4):
    if n < 2:
        t.後に戻る()
        t.左を向く()
    elif n == 2:
        t.後に戻る()
    else:
        t.右を向く()
        t.後に戻る()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI5TotalSelector',
    title: '合計の余りで選ぶ',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `t = Turtle(2, 4)
total = 1
for i in range(1, 4):
    total += i
    match total % 3:
        case 1:
            t.後に戻る()
        case _:
            t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI5SharedCase',
    title: '二つの番号に同じ計算',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `x = 6
for n in range(1, 4):
    match n:
        case 1 | 2:
            x -= 2
        case _:
            x += 1
t = Turtle(x, 4)
t.後に戻る()
t.右を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI5FallbackState',
    title: '知らない状態からの復帰',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `t = Turtle(2, 4)
state = 7
for i in range(2):
    match state:
        case 2:
            t.前に進む()
        case _:
            state = 2
            t.左を向く()
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI5TwoActions',
    title: '一つの case に二つの動き',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `t = Turtle(4, 3)
for n in range(2):
    match n:
        case 0:
            t.右を向く()
            t.前に進む()
        case _:
            t.左を向く()
            t.後に戻る()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI5MatchThenIf',
    title: '選んだ値を if で調べる',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `t = Turtle(4, 4)
state = 5
for i in range(2):
    match i:
        case 0:
            state = 3
        case _:
            state = 1
    if state < 3:
        t.左を向く()
    t.後に戻る()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI5SkippedElif',
    title: '調べられない elif',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `x = 3
n = 4
if n > 3:
    x += 1
elif n == 4:
    x = 0
else:
    x = 6
y = x - 3
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI5IfInsideCase',
    title: 'case の中でもう一度選ぶ',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `t = Turtle(1, 3)
for i in range(3):
    match i % 2:
        case 0:
            if i == 2:
                t.左を向く()
            else:
                t.右を向く()
        case _:
            t.前に進む()
    t.前に進む()
t.後に戻る()`,
  },
  {
    id: 'pythonChallengeI5StateLoop',
    title: '三つの状態を渡り歩く',
    courseId: 'tuBeginner1',
    lectureIndex: 4,
    python: `t = Turtle(4, 1)
state = 1
for i in range(3):
    match state:
        case 1:
            t.左を向く()
            state = 0
        case 0:
            t.前に進む()
            state = 2
        case _:
            t.前に進む()
            state = 1
t.右を向く()`,
  },
];
