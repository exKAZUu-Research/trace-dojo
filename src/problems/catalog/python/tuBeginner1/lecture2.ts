import type { PythonProblem } from '../types';

export const lecture2: PythonProblem[] = [
  {
    id: 'pythonChallengeI2CopiedHeight',
    title: '写した後で下げる高さ',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `y = 4
x = y
y -= 3
t = Turtle(x, y)
t.前に進む()
t.右を向く()
t.前に進む()
t.後に戻る()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI2SwapAtOnce',
    title: '一行で入れ替える座標',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `x = 4
y = 2
x, y = y, x
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()
t.後に戻る()
t.後に戻る()`,
  },
  {
    id: 'pythonChallengeI2KeptValue',
    title: '取っておいた値から作り直す',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `value = 5
kept = value - 4
value //= 2
value = kept + 3
t = Turtle(kept, value)
t.後に戻る()
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI2QuotientRemainder',
    title: '四で割った商と余り',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `total = 17
x = total // 4
y = total % 4
total += y
t = Turtle(x, y)
t.前に進む()
t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI2LateChange',
    title: '出発後に変わった変数',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `x = 4
y = 3
t = Turtle(x, y)
x -= 3
y = x
t.左を向く()
t.前に進む()
t.前に進む()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI2TwoBranches',
    title: '分かれた計算が出会う',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `base = 3
left = base * 2
right = base + 2
x = left - right
y = right - x
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.左を向く()
t.後に戻る()`,
  },
  {
    id: 'pythonChallengeI2HeightFirst',
    title: '高さを先に決め直す',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `x = 2
y = 5
y = x + 2
x = y - 3
t = Turtle(x, y)
t.後に戻る()
t.右を向く()
t.前に進む()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI2MultiplyOrder',
    title: '割ってから掛ける、掛けてから割る',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `n = 7
x = n // 3
x *= 2
y = n * 2 // 3
t = Turtle(x, y)
t.左を向く()
t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI2ChainedUpdate',
    title: '増えた値で減らす',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `x = 5
y = 1
y += 3
x -= y
y -= 2
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI2SavedMiddle',
    title: '途中で保存した値',
    courseId: 'tuBeginner1',
    lectureIndex: 1,
    python: `value = 6
value -= 4
saved = value
value += 3
t = Turtle(saved, value)
t.左を向く()
t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()`,
  },
];
