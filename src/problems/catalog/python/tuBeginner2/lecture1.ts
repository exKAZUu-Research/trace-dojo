import type { PythonProblem } from '../types';

export const lecture1: PythonProblem[] = [
  {
    id: 'pythonChallengeII1TwoNames',
    title: '二つの名前で交互に操る',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `a = Turtle(4, 4)
b = a
c = Turtle(1, 5)
b.後に戻る()
a.左を向く()
b.前に進む()
c.右を向く()
c.前に進む()
a.前に進む()
b.右を向く()
a.後に戻る()
c.後に戻る()`,
  },
  {
    id: 'pythonChallengeII1ExchangeNames',
    title: '一行で名前を取り替える',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `first = Turtle(1, 4)
second = Turtle(5, 2)
first.右を向く()
second.左を向く()
first, second = second, first
first.前に進む()
second.前に進む()
first.左を向く()
second.右を向く()
first.前に進む()
second.前に進む()
first.右を向く()
second.後に戻る()`,
  },
  {
    id: 'pythonChallengeII1PickedFromList',
    title: 'リストから選んだ亀',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `a = Turtle(1, 3)
b = Turtle(5, 3)
pair = [a, b]
selected = pair[0]
selected.右を向く()
pair[0].前に進む()
pair[1].後に戻る()
selected.左を向く()
pair[0].前に進む()
b.左を向く()
b.前に進む()
a.後に戻る()`,
  },
  {
    id: 'pythonChallengeII1OverwrittenSlot',
    title: '上書きされた要素のその後',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `old = Turtle(5, 4)
new = Turtle(2, 2)
slots = [old, new]
held = slots[1]
slots[1] = old
held.前に進む()
slots[1].左を向く()
slots[1].前に進む()
held.左を向く()
new.後に戻る()
old.左を向く()
slots[0].前に進む()`,
  },
  {
    id: 'pythonChallengeII1SwitchActive',
    title: '操る相手を途中で変える',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `first = Turtle(1, 1)
second = Turtle(5, 5)
active = second
active.後に戻る()
active.左を向く()
active = first
active.前に進む()
active.右を向く()
second.前に進む()
first.前に進む()
active.後に戻る()
second.右を向く()`,
  },
  {
    id: 'pythonChallengeII1WaitForRoom',
    title: 'どいてもらってから進む',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `walker = Turtle(1, 3)
walker.右を向く()
blocker = Turtle(2, 3)
if walker.前に進めるか():
    walker.前に進む()
blocker.前に進む()
if walker.前に進めるか():
    walker.前に進む()
walker.前に進む()
walker.左を向く()
walker.前に進む()
blocker.左を向く()
blocker.前に進む()
walker.右を向く()`,
  },
  {
    id: 'pythonChallengeII1SameTurtleTwice',
    title: '最初と最後が同じ亀',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `shared = Turtle(4, 3)
separate = Turtle(1, 1)
turns = [shared, separate, shared]
turns[0].左を向く()
turns[2].左を向く()
shared.前に進む()
turns[1].右を向く()
separate.前に進む()
turns[2].右を向く()
shared.前に進む()
separate.左を向く()
separate.前に進む()`,
  },
  {
    id: 'pythonChallengeII1LendToFunction',
    title: '関数に貸した二匹',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `def draw(t):
    t.後に戻る()
    t.左を向く()
    t.前に進む()

a = Turtle(4, 4)
b = Turtle(2, 2)
draw(b)
a.右を向く()
draw(a)
b.前に進む()
a.左を向く()
b.右を向く()
b.前に進む()`,
  },
  {
    id: 'pythonChallengeII1RememberFirst',
    title: '最初の亀を覚えておく',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `current = Turtle(5, 2)
original = current
current.前に進む()
current = Turtle(1, 4)
current.右を向く()
current.前に進む()
original.左を向く()
original.前に進む()
current.左を向く()
current.後に戻る()
original.右を向く()
original.前に進む()`,
  },
  {
    id: 'pythonChallengeII1LocalRebind',
    title: '関数の中だけの付け替え',
    courseId: 'tuBeginner2',
    lectureIndex: 0,
    python: `def shift(selected, other):
    selected.左を向く()
    selected = other
    selected.右を向く()
    selected.前に進む()

a = Turtle(5, 4)
b = Turtle(1, 2)
shift(a, b)
a.前に進む()
b.後に戻る()
a.左を向く()
a.前に進む()
b.左を向く()
b.前に進む()`,
  },
];
