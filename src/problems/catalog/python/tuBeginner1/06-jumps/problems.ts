import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonBreak1: {
    title: '右の壁まで進む',
    program: `t = Turtle(1, <2-5>)
t.右を向く()
while True:
    if not t.前に進めるか():
        break
    t.前に進む()`,
  },
  pythonBreak2: {
    title: '壁に当たるまでの階段',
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
    title: '四つの壁を左回り',
    program: `t = Turtle(<1-3>, <1-3>)
for i in range(4):
    while True:
        t.前に進む()
        if not t.前に進めるか():
            break
    t.左を向く()`,
  },
  pythonBreak4: {
    title: '三つの壁を右回り',
    program: `t = Turtle(<2-4>, <2-4>)
for i in range(3):
    while True:
        if not t.前に進めるか():
            break
        t.前に進む()
    t.右を向く()`,
  },
  pythonBreak5: {
    title: '壁に当たれば早めに終わる',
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
    title: '三回目だけ休む',
    program: `t = Turtle(<3-6>, 1)
for i in range(<4-6>):
    if i == 2:
        continue
    t.前に進む()`,
  },
  pythonContinue2: {
    title: '曲がる回は進まない',
    program: `t = Turtle(<2-4>, <3-6>)
for i in range(<5-8>):
    if i % 3 == 1:
        t.左を向く()
        continue
    t.前に進む()`,
  },
  pythonContinue3: {
    title: '途中の番号から始まる二周目',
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
    title: '奇数の回は左を向くだけ',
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
    title: '二種類の曲がる回',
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
    title: '三以下になったら終了',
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
    title: '戻る前に打ち切る',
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
    title: '戻った後で打ち切る',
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
    title: '最後の一回は動かない',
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
    title: '初回を飛ばし四回目で終える',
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
    title: '右の壁で左へ曲がる',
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
    title: '同じ番号の回は休む',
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
