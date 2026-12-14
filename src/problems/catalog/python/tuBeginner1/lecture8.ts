import type { PythonProblem } from '../types';

export const lecture8: PythonProblem[] = [
  {
    id: 'pythonChallengeI8BackwardIndex',
    title: '後ろの要素から引く',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `values = [1, 6, 4]
x = 0
for i in range(len(values) - 1, 0, -1):
    x = values[i] - x
t = Turtle(x, 3)
t.前に進む()
t.左を向く()
t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI8OverwriteElement',
    title: '書き換えた要素も足す',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `values = [3, 1]
values[1] = values[0] - 1
total = 0
for value in values:
    total += value
t = Turtle(total, 2)
t.後に戻る()
t.左を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI8CompareNext',
    title: '次の値より大きいとき',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `t = Turtle(4, 3)
values = [5, 2, 4]
for i in range(len(values) - 1):
    if values[i] > values[i + 1]:
        t.左を向く()
    t.前に進む()
t.右を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI8FindFirst',
    title: '三が見つかる場所',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `values = [1, 5, 3, 3]
found = 0
for i in range(len(values)):
    if values[i] == 3:
        found = i
        break
t = Turtle(found, 5)
t.後に戻る()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI8ElementCopy',
    title: '写した値だけ増やす',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `values = [4, 1]
copied = values[1]
copied += 2
x = values[1]
y = copied
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI8CountLetters',
    title: 'moon の o を数える',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `text = "moon"
count = 0
for ch in text:
    if ch == "o":
        count += 1
t = Turtle(count, 4)
t.後に戻る()
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI8ReversedText',
    title: '逆さに読む合図',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `t = Turtle(4, 4)
text = "xxo"
for ch in text[::-1]:
    if ch == "o":
        t.右を向く()
    else:
        t.後に戻る()
t.左を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeI8DifferentLabel',
    title: '違う名前なら次の要素',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `label = "west"
positions = [5, 2]
index = 0
if label != "east":
    index = 1
t = Turtle(positions[index], 3)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeI8TotalLength',
    title: '単語の長さを足す',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `words = ["sky", "by"]
total = 0
for word in words:
    total += len(word)
t = Turtle(total, 1)
t.左を向く()
t.前に進む()
t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeI8UntilComma',
    title: 'カンマまでの文字数',
    courseId: 'tuBeginner1',
    lectureIndex: 7,
    python: `text = "ab,cd"
count = 0
for ch in text:
    if ch == ",":
        break
    count += 1
t = Turtle(count, 5)
t.後に戻る()
t.右を向く()
t.前に進む()`,
  },
];
