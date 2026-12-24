import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonDoubleLoop1: {
    title: '二重ループ(1)',
    program: `t = Turtle(<0-4>, <0-4>)
for i in range(2):
    for j in range(3):
        t.前に進む()
    t.右を向く()`,
  },
  pythonDoubleLoop2: {
    title: '二重ループ(2)',
    program: `t = Turtle(<3-7>, <0-4>)
t.左を向く()
for i in range(2):
    for j in range(3):
        t.前に進む()
    t.右を向く()`,
  },
  pythonDoubleLoop3: {
    title: '二重ループ(3)',
    program: `t = Turtle(<3-7>, <0-3>)
for i in range(4, 1, -1):
    for j in range(i):
        t.前に進む()
    t.左を向く()`,
  },
  pythonDoubleLoop4: {
    title: '二重ループ(4)',
    program: `t = Turtle(<3-7>, <0-3>)
for i in range(3):
    j = i
    while j < 4:
        t.前に進む()
        j += 1
    t.左を向く()`,
  },
  pythonDoubleLoop5: {
    title: '二重ループ(5)',
    program: `t = Turtle(6, 0)
for i in range(<2-4>):
    for j in range(<1-3>):
        t.前に進む()
    t.左を向く()
    for k in range(i + 1):
        t.前に進む()
    t.右を向く()`,
  },
  pythonIf1: {
    title: 'if文を使おう(1)',
    program: `t = Turtle(<4-7>, <0-3>)
for i in range(<7-9>):
    t.前に進む()
    if i % 4 == 3:
        t.左を向く()`,
  },
  pythonIf2: {
    title: 'if文を使おう(2)',
    program: `t = Turtle(<3-5>, <4-6>)
t.右を向く()
for i in range(<6-8>):
    t.前に進む()
    if i % 3 == 0:
        t.右を向く()`,
  },
  pythonIf3: {
    title: 'if文を使おう(3)',
    program: `t = Turtle(<3-7>, <0-3>)
for i in range(<4-6>):
    if i % 2 == 0:
        t.左を向く()
    else:
        t.右を向く()
    t.前に進む()`,
  },
  pythonIf4: {
    title: 'if文を使おう(4)',
    program: `t = Turtle(<2-5>, <2-5>)
for i in range(<4-6>):
    t.前に進む()
    if i % 3 == 1:
        t.左を向く()
    else:
        t.右を向く()`,
  },
  pythonIf5: {
    title: 'if文を使おう(5)',
    program: `t = Turtle(6, <0-4>)
for i in range(<2-4>):
    for j in range(3):
        if j % 2 == 0:
            t.前に進む()
        else:
            t.左を向く()
    t.前に進む()
    t.右を向く()`,
  },
  pythonChallengeI4RestartedCountdown: {
    title: '内側で数え直す数え下ろし',
    program: `t = Turtle(<2-6>, <0-4>)
for i in range(2):
    for j in range(2, 0, -1):
        t.前に進む()
    t.左を向く()`,
    generation: generation.branches,
  },
  pythonChallengeI4IdleFirstPass: {
    title: '範囲が空になる内側ループ',
    program: `t = Turtle(<1-5>, <2-6>)
for i in range(2):
    for j in range(i):
        t.後に戻る()
    t.左を向く()
t.前に進む()
t.右を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.branches,
  },
  pythonChallengeI4OuterTotal: {
    title: '外側の番号を足し込む',
    program: `total = 0
for i in range(1, 3):
    for j in range(2):
        total += i
t = Turtle(total, <1-6>)
t.左を向く()
t.前に進む()
t.前に進む()
t.右を向く()
t.前に進む()`,
    generation: generation.branches,
  },
  pythonChallengeI4MiddleTurn: {
    title: '内側の番号による分岐',
    program: `t = Turtle(<1-5>, <1-5>)
for i in range(2):
    for j in range(3):
        if j == 1:
            t.右を向く()
        else:
            t.前に進む()
t.後に戻る()`,
    generation: generation.branches,
  },
  pythonChallengeI4ShrinkingInner: {
    title: '少なくなる内側の回数',
    program: `t = Turtle(<3-7>, <2-6>)
for i in range(3):
    for j in range(i, 2):
        t.後に戻る()
    t.右を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.branches,
  },
  pythonChallengeI4DecreaseThenTest: {
    title: '減らした直後に判定',
    program: `t = Turtle(<1-5>, <2-6>)
n = 3
for i in range(3):
    n -= 1
    if n > 1:
        t.後に戻る()
    else:
        t.右を向く()
t.前に進む()`,
    generation: generation.branches,
  },
  pythonChallengeI4TwoIfs: {
    title: '続けて成り立つ二つの if',
    program: `t = Turtle(<2-6>, <1-5>)
state = 1
for i in range(2):
    if state == 1:
        state = 0
        t.左を向く()
    if state == 0:
        t.前に進む()
t.右を向く()`,
    generation: generation.branches,
  },
  pythonChallengeI4NestedIf: {
    title: '二段構えの条件',
    program: `t = Turtle(<4-7>, <1-6>)
for i in range(3):
    if i < 2:
        if i == 0:
            t.左を向く()
        else:
            t.前に進む()
    t.前に進む()
t.右を向く()`,
    generation: generation.branches,
  },
  pythonChallengeI4PlusMinus: {
    title: '増やす回と減らす回',
    program: `x = <3-7>
for i in range(2):
    if i == 1:
        x -= 3
    else:
        x += 1
t = Turtle(x, <0-4>)
t.前に進む()
t.前に進む()
t.右を向く()
t.前に進む()`,
    generation: generation.branches,
  },
  pythonChallengeI4RememberPrevious: {
    title: '前の回の番号を覚える',
    program: `t = Turtle(<2-6>, <1-5>)
previous = 3
for i in range(3):
    if previous == 0:
        t.左を向く()
    else:
        t.前に進む()
    previous = i
t.前に進む()`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
