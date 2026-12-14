import type { PythonProblem } from '../types';

export const lecture6: PythonProblem[] = [
  {
    id: 'pythonChallengeI6DropBelow',
    title: '三以下になったら終了',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `total = 6
for i in range(1, 6):
    total -= i
    if total <= 3:
        break
t = Turtle(total, 2)
t.右を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI6BreakFirst',
    title: '戻る前に打ち切る',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `t = Turtle(4, 5)
for i in range(5):
    if i == 2:
        break
    t.後に戻る()
t.左を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI6BreakLast',
    title: '戻った後で打ち切る',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `t = Turtle(4, 5)
for i in range(4):
    t.後に戻る()
    if i == 1:
        break
t.前に進む()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI6InnerOnly',
    title: '短くなる内側の繰り返し',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `t = Turtle(4, 2)
for i in range(2):
    for j in range(4):
        t.前に進む()
        if j == 1 - i:
            break
    t.左を向く()
t.後に戻る()`,
  },
  {
    id: 'pythonChallengeI6SkippedSubtraction',
    title: '引かない回がある引き算',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `total = 8
for i in range(1, 5):
    if i == 3:
        continue
    total -= i
t = Turtle(total, 4)
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI6LastOneSkipped',
    title: '最後の一回は動かない',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `t = Turtle(3, 5)
remaining = 3
while remaining > 0:
    remaining -= 1
    if remaining == 0:
        continue
    t.後に戻る()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI6SkipAndQuit',
    title: '初回を飛ばし四回目で終える',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `t = Turtle(5, 1)
for i in range(6):
    if i == 0:
        continue
    if i == 3:
        break
    t.前に進む()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI6TurnAtWall',
    title: '右の壁で左へ曲がる',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `t = Turtle(4, 2)
t.右を向く()
for i in range(5):
    if not t.前に進めるか():
        t.左を向く()
        break
    t.前に進む()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI6InnerSkip',
    title: '同じ番号の回は休む',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `t = Turtle(4, 4)
for i in range(2):
    for j in range(3):
        if j == i:
            continue
        t.後に戻る()
    t.左を向く()`,
  },
  {
    id: 'pythonChallengeI6MatchThenBreak',
    title: 'match の後でループを抜ける',
    courseId: 'tuBeginner1',
    lectureIndex: 5,
    python: `t = Turtle(3, 4)
for i in range(5):
    match i:
        case 0:
            t.左を向く()
        case _:
            t.前に進む()
    if i == 2:
        break
    t.左を向く()`,
  },
];
