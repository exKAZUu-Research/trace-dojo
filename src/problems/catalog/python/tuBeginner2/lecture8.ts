import type { PythonProblem } from '../types';

export const lecture8: PythonProblem[] = [
  {
    id: 'pythonChallengeII8FirstRowTotal',
    title: '一行目だけを合計する',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `grid = [[3, 1], [1, 1]]
total = 0
for value in grid[0]:
    total += value
t = Turtle(total, 3)
t.後に戻る()
t.左を向く()
t.前に進む()
t.右を向く()`,
  },
  {
    id: 'pythonChallengeII8FirstOfEachRow',
    title: '各行の先頭を集める',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `grid = [[2, 5], [3, 1]]
total = 0
for row in grid:
    total += row[0]
t = Turtle(total, 3)
t.後に戻る()
t.左を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeII8CornerCheck',
    title: '左上と右下の大小',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `grid = [[4, 1], [2, 3]]
x = grid[1][0]
y = grid[1][1]
t = Turtle(x, y)
if grid[0][0] > grid[1][1]:
    t.右を向く()
else:
    t.左を向く()
t.前に進む()
t.前に進む()
t.左を向く()
t.後に戻る()`,
  },
  {
    id: 'pythonChallengeII8UnevenRows',
    title: '二つの行と一つの行',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `rows = [[1, 1], [3]]
total = 0
for row in rows:
    for value in row:
        total += value
t = Turtle(total, 2)
t.左を向く()
t.前に進む()
t.前に進む()
t.右を向く()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeII8UpdatedCell',
    title: '上書きしたマスから出発',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `grid = [[3, 1], [2, 4]]
grid[0][1] = grid[1][0] + 2
x = grid[0][1]
y = grid[0][0] - 1
t = Turtle(x, y)
t.左を向く()
t.前に進む()
t.右を向く()
t.前に進む()
t.後に戻る()`,
  },
  {
    id: 'pythonChallengeII8RowNickname',
    title: '行に付けた別の名前',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `grid = [[1, 3], [2, 5]]
row = grid[1]
row[1] = row[0] - 1
x = grid[0][1]
y = grid[1][1]
t = Turtle(x, y)
t.前に進む()
t.右を向く()
t.前に進む()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeII8PreviousLayer',
    title: '一つ前の層を読む',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `layers = [[[2, 4]], [[5, 1]]]
layer = 1
layer -= 1
x = layers[layer][0][0]
y = layers[layer][0][1]
t = Turtle(x, y)
t.後に戻る()
t.右を向く()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeII8TwoLayers',
    title: '二つの層の差と和',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `layers = [[[4, 1]], [[1, 3]]]
x = layers[0][0][0] - layers[1][0][0]
y = layers[0][0][1] + layers[1][0][1]
t = Turtle(x, y)
t.後に戻る()
t.左を向く()
t.前に進む()
t.右を向く()
t.後に戻る()
t.前に進む()`,
  },
  {
    id: 'pythonChallengeII8SavedRow',
    title: '入れ替える前の行を残す',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `layers = [[[1, 5]], [[4, 2]]]
saved = layers[1][0]
layers[1][0] = layers[0][0]
x = layers[1][0][0]
y = saved[1]
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
  },
  {
    id: 'pythonChallengeII8EveryValue',
    title: '三重のループで全部足す',
    courseId: 'tuBeginner2',
    lectureIndex: 7,
    python: `layers = [[[1, 1]], [[1], [1]]]
total = 0
for layer in layers:
    for row in layer:
        for value in row:
            total += value
t = Turtle(total, 3)
t.左を向く()
t.前に進む()
t.前に進む()
t.右を向く()
t.後に戻る()`,
  },
];
