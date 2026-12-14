import type { PythonProblem } from '../types';

export const lecture4: PythonProblem[] = [
  {
    id: 'pythonChallengeI4RestartedCountdown',
    title: '毎回二から数え下ろす',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `t = Turtle(2, 2)
for i in range(2):
    for j in range(2, 0, -1):
        t.前に進む()
    t.左を向く()`,
  },
  {
    id: 'pythonChallengeI4IdleFirstPass',
    title: '一周目は動かない',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `t = Turtle(4, 4)
for i in range(2):
    for j in range(i):
        t.後に戻る()
    t.左を向く()
t.前に進む()
t.右を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI4OuterTotal',
    title: '外側の番号を足し込む',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `total = 0
for i in range(1, 3):
    for j in range(2):
        total += i
t = Turtle(total, 3)
t.左を向く()
t.前に進む()
t.前に進む()
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI4MiddleTurn',
    title: '真ん中の回で曲がる',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `t = Turtle(3, 2)
for i in range(2):
    for j in range(3):
        if j == 1:
            t.右を向く()
        else:
            t.前に進む()
t.後に戻る()`,
  },
  {
    id: 'pythonChallengeI4ShrinkingInner',
    title: '少なくなる内側の回数',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `t = Turtle(3, 4)
for i in range(3):
    for j in range(i, 2):
        t.後に戻る()
    t.右を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI4DecreaseThenTest',
    title: '減らした直後に判定',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `t = Turtle(3, 4)
n = 3
for i in range(3):
    n -= 1
    if n > 1:
        t.後に戻る()
    else:
        t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI4TwoIfs',
    title: '続けて成り立つ二つの if',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `t = Turtle(4, 3)
state = 1
for i in range(2):
    if state == 1:
        state = 0
        t.左を向く()
    if state == 0:
        t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI4NestedIf',
    title: '二段構えの条件',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `t = Turtle(5, 2)
for i in range(3):
    if i < 2:
        if i == 0:
            t.左を向く()
        else:
            t.前に進む()
    t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI4PlusMinus',
    title: '増やす回と減らす回',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `x = 5
for i in range(2):
    if i == 1:
        x -= 3
    else:
        x += 1
t = Turtle(x, 1)
t.前に進む()
t.前に進む()
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI4RememberPrevious',
    title: '前の回の番号を覚える',
    courseId: 'tuBeginner1',
    lectureIndex: 3,
    python: `t = Turtle(4, 2)
previous = 3
for i in range(3):
    if previous == 0:
        t.左を向く()
    else:
        t.前に進む()
    previous = i
t.前に進む()`,
  },
];
