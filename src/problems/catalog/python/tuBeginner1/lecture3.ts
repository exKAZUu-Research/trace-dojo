import type { PythonProblem } from '../types';

export const lecture3: PythonProblem[] = [
  {
    id: 'pythonChallengeI3CountdownAdvance',
    title: '戻りすぎた分を取り戻す',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `t = Turtle(4, 5)
t.後に戻る()
t.後に戻る()
t.後に戻る()
for i in range(2, 0, -1):
    t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI3OddCounter',
    title: '奇数だけの番号',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `t = Turtle(3, 3)
for i in range(1, 7, 2):
    t.後に戻る()
    t.右を向く()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI3SpendTwo',
    title: '一つだけ残る予算',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `t = Turtle(5, 1)
budget = 7
while budget > 1:
    t.前に進む()
    budget -= 2
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI3SubtractedOrigin',
    title: '引き続けて決まる出発点',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `total = 10
for i in range(1, 4):
    total -= i
x = total - 3
t = Turtle(x, total)
t.後に戻る()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI3HalvingStop',
    title: '半分になるカウンター',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `t = Turtle(4, 6)
n = 8
while n > 1:
    t.後に戻る()
    n //= 2
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI3UpAndDown',
    title: '数え上げてから数え下ろす',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `t = Turtle(3, 1)
n = 0
while n < 2:
    t.前に進む()
    n += 1
t.左を向く()
while n > 0:
    t.前に進む()
    n -= 1`,
  },
  {
    id: 'pythonChallengeI3MeetingValues',
    title: '上と下から近づく',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `t = Turtle(4, 5)
low = 0
high = 4
while low < high:
    t.後に戻る()
    low += 1
    high -= 1
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI3DecreaseFirst',
    title: '減らしてから曲がる',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `t = Turtle(2, 4)
remaining = 2
while remaining > 0:
    remaining -= 1
    t.前に進む()
    t.右を向く()
t.後に戻る()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI3EvenTotal',
    title: '偶数の合計を割る',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `total = 3
for i in range(3):
    total += i * 2
x = total % 5
y = total // 5
t = Turtle(x, y)
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI3EmptyRange',
    title: '空っぽの range',
    courseId: 'tuBeginner1',
    lectureIndex: 2,
    python: `t = Turtle(4, 3)
t.後に戻る()
for i in range(3, 3):
    t.前に進む()
t.左を向く()
for j in range(3):
    t.前に進む()
t.右を向く()`,
  },
];
