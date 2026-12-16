import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonNestedList1: {
    title: '命令と回数の組',
    program: `commands = [[0, 3], [2, 1], [0, 3], [1, 3], [0, 2]]
t = Turtle(<3-7>, <0-2>)
for i in range(len(commands)):
    count = commands[i][1]
    match commands[i][0]:
        case 0:
            for j in range(count):
                t.前に進む()
        case 1:
            for j in range(count):
                t.右を向く()
        case 2:
            for j in range(count):
                t.左を向く()`,
  },
  pythonNestedList2: {
    title: '回数のいらない命令もある',
    program: `commands = [[0, 2], [1], [0, 3], [2], [0, 2]]
t = Turtle(<0-3>, <0-2>)
for i in range(len(commands)):
    match commands[i][0]:
        case 0:
            count = commands[i][1]
            for j in range(count):
                t.前に進む()
        case 1:
            t.右を向く()
        case 2:
            t.左を向く()`,
  },
  pythonNestedList3: {
    title: '言葉で書いた命令の表',
    program: `def move_turtle(t, command):
    match command[0]:
        case "forward":
            steps = command[1]
            for i in range(steps):
                t.前に進む()
        case "right":
            t.右を向く()
        case "left":
            t.左を向く()

commands = [
    ["forward", 2],
    ["left"],
    ["forward", 4],
    ["right"],
    ["forward", 1],
]
t = Turtle(<4-7>, <1-3>)
for i in range(len(commands)):
    move_turtle(t, commands[i])`,
  },
  pythonNestedList4: {
    title: '亀を置く命令から始まる表',
    program: `commands = [
    ["put", <3-6>, <0-2>],
    ["forward", 2],
    ["left"],
    ["forward", 3],
    ["right"],
    ["forward", 2],
]
t = None
for i in range(len(commands)):
    name = commands[i][0]
    match name:
        case "put":
            t = Turtle(commands[i][1], commands[i][2])
        case "forward":
            steps = commands[i][1]
            for j in range(steps):
                t.前に進む()
        case "right":
            t.右を向く()
        case "left":
            t.左を向く()`,
  },
  pythonNestedList5: {
    title: '途中で置き直される亀',
    program: `commands = [
    ["put", <3-7>, 4],
    ["left"],
    ["forward", 3],
    ["put", <0-3>, 0],
    ["forward", 2],
    ["right"],
    ["forward", 4],
]
t = None
for i in range(len(commands)):
    name = commands[i][0]
    match name:
        case "put":
            # 変数 t が上書きされ、どこからも参照されなくなった亀は、
            # 盤面から消えることとする。
            t = Turtle(commands[i][1], commands[i][2])
        case "forward":
            steps = commands[i][1]
            for j in range(steps):
                t.前に進む()
        case "right":
            t.右を向く()
        case "left":
            t.左を向く()`,
  },
  pythonNestedList6: {
    title: '三匹に別々の命令の列',
    program: `commands = [
    ["F", "F", "F"],
    ["F", "F", "L", "F", "F"],
    ["R", "F", "L", "F", "F"],
]
turtles = []
for n in range(len(commands)):
    turtles.append(Turtle(n + <2-4>, <0-3>))

for n in range(len(commands)):
    for i in range(len(commands[n])):
        command = commands[n][i]
        match command:
            case "F":
                turtles[n].前に進む()
            case "R":
                turtles[n].右を向く()
            case "L":
                turtles[n].左を向く()`,
  },
  pythonTripleNestedList1: {
    title: '出発点も命令も一つの表に',
    program: `data = [
    [[<4-7>, <0-3>], [2, 1], [0, 4]],
    [[1, 4], [1, 1], [0, 3]],
]
turtles = []
for i in range(len(data)):
    turtles.append(Turtle(data[i][0][0], data[i][0][1]))
    for j in range(1, len(data[i])):
        count = data[i][j][1]
        match data[i][j][0]:
            case 0:
                for k in range(count):
                    turtles[i].前に進む()
            case 1:
                for k in range(count):
                    turtles[i].右を向く()
            case 2:
                for k in range(count):
                    turtles[i].左を向く()`,
  },
  pythonTripleNestedList2: {
    title: '三匹分の命令と回数',
    program: `data = [
    [[<3-7>, <0-2>], ["left", 1], ["forward", 2]],
    [[1, 4], ["forward", 2], ["right", 3], ["forward", 1]],
    [[3, 5], ["right", 2], ["forward", 3]],
]
turtles = []
for i in range(len(data)):
    turtles.append(Turtle(data[i][0][0], data[i][0][1]))
    for j in range(1, len(data[i])):
        command = data[i][j][0]
        times = data[i][j][1]
        match command:
            case "forward":
                for k in range(times):
                    turtles[i].前に進む()
            case "right":
                for k in range(times):
                    turtles[i].右を向く()
            case "left":
                for k in range(times):
                    turtles[i].左を向く()`,
  },
  pythonTripleNestedList3: {
    title: '出発点と命令の列の組',
    program: `data = [
    [[<2-7>, <0-2>], ["F", "L", "F", "F"]],
    [[2, 4], ["R", "F", "R", "F"]],
]
turtles = []
for i in range(len(data)):
    turtles.append(Turtle(data[i][0][0], data[i][0][1]))
    for j in range(len(data[i][1])):
        command = data[i][1][j]
        match command:
            case "F":
                turtles[i].前に進む()
            case "R":
                turtles[i].右を向く()
            case "L":
                turtles[i].左を向く()`,
  },
  pythonTripleNestedList4: {
    title: '四匹分の命令の表',
    program: `data = [
    [[4, 1], ["F", "R", "F", "F"]],
    [[3, 4], ["L", "F", "L", "F"]],
    [[5, 5], ["R", "R", "F", "L", "F"]],
    [[<1-6>, 0], ["F", "L", "F", "R", "F"]],
]
turtles = []
for i in range(len(data)):
    turtles.append(Turtle(data[i][0][0], data[i][0][1]))
    for j in range(len(data[i][1])):
        command = data[i][1][j]
        match command:
            case "F":
                turtles[i].前に進む()
            case "R":
                turtles[i].右を向く()
            case "L":
                turtles[i].左を向く()`,
  },
  pythonChallengeII8FirstRowTotal: {
    title: '一行目だけを合計する',
    program: `grid = [[3, <0-3>], [1, 1]]
total = 0
for value in grid[0]:
    total += value
t = Turtle(total, 3)
t.後に戻る()
t.左を向く()
t.前に進む()
t.右を向く()`,
    generation: generation.exceptions,
  },
  pythonChallengeII8FirstOfEachRow: {
    title: '各行の先頭を集める',
    program: `grid = [[2, 5], [<1-4>, 1]]
total = 0
for row in grid:
    total += row[0]
t = Turtle(total, 3)
t.後に戻る()
t.左を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.exceptions,
  },
  pythonChallengeII8CornerCheck: {
    title: '左上と右下の大小',
    program: `grid = [[4, 1], [<1-4>, 3]]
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
    generation: generation.exceptions,
  },
  pythonChallengeII8UnevenRows: {
    title: '二つの行と一つの行',
    program: `rows = [[1, 1], [<2-5>]]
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
    generation: generation.exceptions,
  },
  pythonChallengeII8UpdatedCell: {
    title: '上書きしたマスから出発',
    program: `grid = [[3, 1], [<1-4>, 4]]
grid[0][1] = grid[1][0] + 2
x = grid[0][1]
y = grid[0][0] - 1
t = Turtle(x, y)
t.左を向く()
t.前に進む()
t.右を向く()
t.前に進む()
t.後に戻る()`,
    generation: generation.exceptions,
  },
  pythonChallengeII8RowNickname: {
    title: '行に付けた別の名前',
    program: `grid = [[1, 4], [<1-4>, 5]]
row = grid[1]
row[1] = row[0] - 1
x = grid[0][1]
y = grid[1][1]
t = Turtle(x, y)
t.前に進む()
t.右を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.exceptions,
  },
  pythonChallengeII8PreviousLayer: {
    title: '一つ前の層を読む',
    program: `layers = [[[<1-4>, 4]], [[5, 1]]]
layer = 1
layer -= 1
x = layers[layer][0][0]
y = layers[layer][0][1]
t = Turtle(x, y)
t.後に戻る()
t.右を向く()
t.前に進む()
t.左を向く()`,
    generation: generation.exceptions,
  },
  pythonChallengeII8TwoLayers: {
    title: '二つの層の差と和',
    program: `layers = [[[<3-6>, 1]], [[1, 3]]]
x = layers[0][0][0] - layers[1][0][0]
y = layers[0][0][1] + layers[1][0][1]
t = Turtle(x, y)
t.後に戻る()
t.左を向く()
t.前に進む()
t.右を向く()
t.後に戻る()
t.前に進む()`,
    generation: generation.exceptions,
  },
  pythonChallengeII8SavedRow: {
    title: '入れ替える前の行を残す',
    program: `layers = [[[<0-3>, 5]], [[4, 2]]]
saved = layers[1][0]
layers[1][0] = layers[0][0]
x = layers[1][0][0]
y = saved[1]
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
    generation: generation.exceptions,
  },
  pythonChallengeII8EveryValue: {
    title: '三重のループで全部足す',
    program: `layers = [[[1, 1]], [[1], [<1-4>]]]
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
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
