import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonList1: {
    title: 'リストを使おう(1)',
    program: `def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

t = Turtle(<2-5>, 3)
steps = [1, 2, <3-5>]
for i in range(len(steps)):
    N歩前に進む(t, steps[i])
    t.左を向く()`,
  },
  pythonList2: {
    title: 'リストを使おう(2)',
    program: `def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

t = Turtle(<5-7>, <1-3>)
steps = [<3-5>, 5, 4]
for i in range(len(steps)):
    N歩前に進む(t, steps[i])
    t.左を向く()`,
  },
  pythonList3: {
    title: 'リストを使おう(3)',
    program: `t = Turtle(<2-5>, 1)
commands = [0, 2, 0, 0, 1, 0]
for i in range(len(commands)):
    match commands[i]:
        case 0:
            t.前に進む()
        case 1:
            t.右を向く()
        case 2:
            t.左を向く()`,
  },
  pythonList4: {
    title: 'リストを使おう(4)',
    program: `t = Turtle(<0-3>, 2)
commands = [1, 0, 2, 0, 0]
for command in commands:
    match command:
        case 0:
            t.前に進む()
        case 1:
            t.右を向く()
        case 2:
            t.左を向く()`,
  },
  pythonList5: {
    title: 'リストを使おう(5)',
    program: `t = Turtle(<0-4>, 0)
commands = [0, 3, 0, 1, 0, 2, 0]
steps = 1
for command in commands:
    match command:
        case 0:
            for i in range(steps):
                t.前に進む()
        case 1:
            t.右を向く()
        case 2:
            t.左を向く()
        case 3:
            steps += 1`,
  },
  pythonString1: {
    title: '文字列を使おう(1)',
    program: `t = Turtle(<3-6>, 1)
s = "flffrf"
for i in range(len(s)):
    match s[i]:
        case "f":
            t.前に進む()
        case "r":
            t.右を向く()
        case "l":
            t.左を向く()`,
  },
  pythonString2: {
    title: '文字列を使おう(2)',
    program: `t = Turtle(<1-4>, 3)
s = "rffblf"
for i in range(len(s)):
    match s[i]:
        case "f":
            t.前に進む()
        case "r":
            t.右を向く()
        case "l":
            t.左を向く()
        case "b":
            t.後に戻る()`,
  },
  pythonString3: {
    title: '文字列を使おう(3)',
    program: `t = Turtle(<0-3>, 2)
s = "frffl"
for ch in s:
    match ch:
        case "f":
            t.前に進む()
        case "r":
            t.右を向く()
        case "l":
            t.左を向く()`,
  },
  pythonString4: {
    title: '文字列を使おう(4)',
    program: `def parse(t, command):
    if command == "go":
        t.前に進む()
    elif command == "left":
        t.左を向く()

t = Turtle(<3-6>, 2)
commands = ["left", "stop", "go"]
for command in commands:
    t.前に進む()
    parse(t, command)`,
  },
  pythonString5: {
    title: '文字列を使おう(5)',
    program: `def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

def parse(t, command, n):
    if command == "go":
        N歩前に進む(t, n)
    elif command == "right":
        t.右を向く()
    elif command == "left":
        t.左を向く()

t = Turtle(<3-6>, 1)
commands = ["go", "add", "left", "go", "add", "right", "go"]
x = 1
for command in commands:
    parse(t, command, x)
    if command == "add":
        x += 1`,
  },
  pythonChallengeI8BackwardIndex: {
    title: '後ろの要素から引く',
    program: `values = [1, 6, 4]
x = 0
for i in range(len(values) - 1, 0, -1):
    x = values[i] - x
t = Turtle(x, <2-6>)
t.前に進む()
t.左を向く()
t.前に進む()
t.右を向く()`,
    generation: generation.arrays,
  },
  pythonChallengeI8OverwriteElement: {
    title: '書き換えた要素も足す',
    program: `values = [3, 1]
values[1] = values[0] - 1
total = 0
for value in values:
    total += value
t = Turtle(total, <1-5>)
t.後に戻る()
t.左を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.arrays,
  },
  pythonChallengeI8CompareNext: {
    title: '次の値より大きいとき',
    program: `t = Turtle(<2-6>, 3)
values = [5, 2, 4]
for i in range(len(values) - 1):
    if values[i] > values[i + 1]:
        t.左を向く()
    t.前に進む()
t.右を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.arrays,
  },
  pythonChallengeI8FindFirst: {
    title: '三が見つかる場所',
    program: `values = [1, 5, 3, 3]
found = 0
for i in range(len(values)):
    if values[i] == 3:
        found = i
        break
t = Turtle(found, <2-6>)
t.後に戻る()
t.右を向く()`,
    generation: generation.arrays,
  },
  pythonChallengeI8ElementCopy: {
    title: '写した値だけ増やす',
    program: `values = [4, <1-5>]
copied = values[1]
copied += 2
x = values[1]
y = copied
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
    generation: generation.arrays,
  },
  pythonChallengeI8CountLetters: {
    title: 'moon の o を数える',
    program: `text = "moon"
count = 0
for ch in text:
    if ch == "o":
        count += 1
t = Turtle(count, <2-6>)
t.後に戻る()
t.右を向く()
t.前に進む()`,
    generation: generation.arrays,
  },
  pythonChallengeI8ReversedText: {
    title: '逆さに読む合図',
    program: `t = Turtle(<2-6>, 4)
text = "xxo"
for ch in text[::-1]:
    if ch == "o":
        t.右を向く()
    else:
        t.後に戻る()
t.左を向く()
t.前に進む()`,
    generation: generation.arrays,
  },
  pythonChallengeI8DifferentLabel: {
    title: '違う名前なら次の要素',
    program: `label = "west"
positions = [5, 2]
index = 0
if label != "east":
    index = 1
t = Turtle(positions[index], <2-6>)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
    generation: generation.arrays,
  },
  pythonChallengeI8TotalLength: {
    title: '単語の長さを足す',
    program: `words = ["sky", "by"]
total = 0
for word in words:
    total += len(word)
t = Turtle(total, <1-5>)
t.左を向く()
t.前に進む()
t.前に進む()
t.右を向く()`,
    generation: generation.arrays,
  },
  pythonChallengeI8UntilComma: {
    title: 'カンマまでの文字数',
    program: `text = "ab,cd"
count = 0
for ch in text:
    if ch == ",":
        break
    count += 1
t = Turtle(count, <2-6>)
t.後に戻る()
t.右を向く()
t.前に進む()`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
