import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonBreak1: {
    title: 'break文を使おう(1)',
    program: `t = Turtle(1, <2-5>)
t.右を向く()
while True:
    if not t.前に進めるか():
        break
    t.前に進む()`,
  },
  pythonBreak2: {
    title: 'break文を使おう(2)',
    program: `t = Turtle(<3-5>, <2-5>)
while True:
    if not t.前に進めるか():
        break
    t.前に進む()
    t.左を向く()

    if not t.前に進めるか():
        break
    t.前に進む()
    t.右を向く()`,
  },
  pythonBreak3: {
    title: 'break文を使おう(3)',
    program: `t = Turtle(<1-3>, <1-3>)
for i in range(4):
    while True:
        t.前に進む()
        if not t.前に進めるか():
            break
    t.左を向く()`,
  },
  pythonBreak4: {
    title: 'break文を使おう(4)',
    program: `t = Turtle(<2-4>, <2-4>)
for i in range(3):
    while True:
        if not t.前に進めるか():
            break
        t.前に進む()
    t.右を向く()`,
  },
  pythonBreak5: {
    title: 'break文を使おう(5)',
    program: `t = Turtle(<2-4>, <4-6>)
for i in range(3):
    for j in range(5):
        if not t.前に進めるか():
            break
        t.前に進む()
        if j % 2 == 0:
            t.右を向く()
        else:
            t.左を向く()
    t.左を向く()`,
  },
  pythonContinue1: {
    title: 'continue文を使おう(1)',
    program: `t = Turtle(<3-6>, 1)
for i in range(<4-6>):
    if i == 2:
        continue
    t.前に進む()`,
  },
  pythonContinue2: {
    title: 'continue文を使おう(2)',
    program: `t = Turtle(<2-4>, <3-6>)
for i in range(<5-8>):
    if i % 3 == 1:
        t.左を向く()
        continue
    t.前に進む()`,
  },
  pythonContinue3: {
    title: 'continue文を使おう(3)',
    program: `t = Turtle(<4-7>, 0)
for i in range(2):
    for j in range(i * 3, 8):
        if j % 4 == 1:
            t.左を向く()
            continue
        elif j % 4 == 3:
            t.右を向く()
            continue
        t.前に進む()
    t.右を向く()`,
  },
  pythonContinue4: {
    title: 'continue文を使おう(4)',
    program: `t = Turtle(<1-4>, 2)
for i in range(3):
    for j in range(i, 6):
        if j % 2 == 1:
            t.左を向く()
            continue
        if t.前に進めるか():
            t.前に進む()
    t.右を向く()`,
  },
  pythonContinue5: {
    title: 'continue文を使おう(5)',
    program: `t = Turtle(<2-5>, 3)
for i in range(3):
    for j in range(i, 5):
        if j % 4 == 1:
            t.右を向く()
            continue
        elif j % 3 == 0:
            t.左を向く()
            continue
        if t.前に進めるか():
            t.前に進む()`,
  },
  pythonChallengeI6DropBelow: {
    title: '残りの数を調べる break',
    program: `total = 6
for i in range(1, 6):
    total -= i
    if total <= 3:
        break
t = Turtle(total, <1-6>)
t.右を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.jumps,
  },
  pythonChallengeI6BreakFirst: {
    title: '動く前の break',
    program: `t = Turtle(<2-6>, 5)
for i in range(5):
    if i == 2:
        break
    t.後に戻る()
t.左を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.jumps,
  },
  pythonChallengeI6BreakLast: {
    title: '動いた後の break',
    program: `t = Turtle(<1-5>, 5)
for i in range(4):
    t.後に戻る()
    if i == 1:
        break
t.前に進む()
t.左を向く()
t.前に進む()`,
    generation: generation.jumps,
  },
  pythonChallengeI6InnerOnly: {
    title: '短くなる内側の繰り返し',
    program: `t = Turtle(<2-6>, 2)
for i in range(2):
    for j in range(4):
        t.前に進む()
        if j == 1 - i:
            break
    t.左を向く()
t.後に戻る()`,
    generation: generation.jumps,
  },
  pythonChallengeI6SkippedSubtraction: {
    title: '引かない回がある引き算',
    program: `total = 8
for i in range(1, 5):
    if i == 3:
        continue
    total -= i
t = Turtle(total, <2-6>)
t.右を向く()
t.前に進む()`,
    generation: generation.jumps,
  },
  pythonChallengeI6LastOneSkipped: {
    title: '減らしてから continue',
    program: `t = Turtle(<1-5>, 5)
remaining = 3
while remaining > 0:
    remaining -= 1
    if remaining == 0:
        continue
    t.後に戻る()
t.左を向く()
t.前に進む()`,
    generation: generation.jumps,
  },
  pythonChallengeI6SkipAndQuit: {
    title: 'continue と break を一つのループに',
    program: `t = Turtle(<2-6>, 1)
for i in range(6):
    if i == 0:
        continue
    if i == 3:
        break
    t.前に進む()
t.左を向く()
t.前に進む()`,
    generation: generation.jumps,
  },
  pythonChallengeI6TurnAtWall: {
    title: '移動の可否と break',
    program: `t = Turtle(<2-6>, 2)
t.右を向く()
for i in range(5):
    if not t.前に進めるか():
        t.左を向く()
        break
    t.前に進む()
t.前に進む()
t.左を向く()`,
    generation: generation.jumps,
  },
  pythonChallengeI6InnerSkip: {
    title: '内側で同じ番号を飛ばす',
    program: `t = Turtle(<1-5>, 4)
for i in range(2):
    for j in range(3):
        if j == i:
            continue
        t.後に戻る()
    t.左を向く()`,
    generation: generation.jumps,
  },
  pythonChallengeI6MatchThenBreak: {
    title: 'match の後でループを抜ける',
    program: `t = Turtle(<2-6>, 4)
for i in range(5):
    match i:
        case 0:
            t.左を向く()
        case _:
            t.前に進む()
    if i == 2:
        break
    t.左を向く()`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
