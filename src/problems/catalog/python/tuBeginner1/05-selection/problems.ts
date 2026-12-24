import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonElif1: {
    title: 'elif文を使おう(1)',
    program: `t = Turtle(3, 2)
for i in range(<5-8>):
    if i < 3:
        t.前に進む()
    elif i == 3:
        t.右を向く()
    else:
        t.後に戻る()`,
  },
  pythonElif2: {
    title: 'elif文を使おう(2)',
    program: `t = Turtle(6, 1)
for i in range(<5-8>):
    if i % 4 == 0:
        t.左を向く()
    elif i % 4 == 1:
        t.前に進む()
    elif i % 4 == 2:
        t.右を向く()
    else:
        t.前に進む()`,
  },
  pythonElif3: {
    title: 'elif文を使おう(3)',
    program: `t = Turtle(<4-7>, 5)
for i in range(7):
    if i < 2:
        t.後に戻る()
    elif i == 3:
        t.左を向く()
    elif i == <4-6>:
        t.右を向く()
    else:
        t.前に進む()`,
  },
  pythonElif4: {
    title: 'elif文を使おう(4)',
    program: `t = Turtle(<1-4>, 4)
for i in range(<6-8>):
    if i % 5 == 0:
        t.後に戻る()
    elif i % 5 == 1:
        t.右を向く()
    elif i % 5 == 2:
        t.前に進む()
    else:
        t.左を向く()`,
  },
  pythonElif5: {
    title: 'elif文を使おう(5)',
    program: `t = Turtle(<4-7>, 0)
for i in range(<7-9>):
    if i % 5 == 2:
        t.左を向く()
    elif i % 5 == 4:
        t.右を向く()
    else:
        t.前に進む()`,
  },
  pythonMatch1: {
    title: 'match文を使おう(1)',
    program: `t = Turtle(3, 5)
for i in range(<5-8>):
    match i:
        case 0 | 2:
            t.後に戻る()
        case 1:
            t.右を向く()
        case _:
            t.前に進む()`,
  },
  pythonMatch2: {
    title: 'match文を使おう(2)',
    program: `t = Turtle(2, 2)
for i in range(<5-8>):
    match i % 3:
        case 0:
            t.前に進む()
        case 1:
            t.右を向く()
        case _:
            t.後に戻る()`,
  },
  pythonMatch3: {
    title: 'match文を使おう(3)',
    program: `t = Turtle(<2-5>, 4)
for i in range(<6-8>):
    match i:
        case 0 | 1:
            t.後に戻る()
        case 2:
            t.右を向く()
        case 3 | 4:
            t.前に進む()
        case _:
            t.左を向く()`,
  },
  pythonMatch4: {
    title: 'match文を使おう(4)',
    program: `t = Turtle(<2-5>, 4)
for i in range(<7-9>):
    match i % 5:
        case 0:
            t.右を向く()
        case 1:
            t.前に進む()
        case 2:
            t.左を向く()
        case _:
            t.後に戻る()`,
  },
  pythonMatch5: {
    title: 'match文を使おう(5)',
    program: `t = Turtle(<1-4>, 5)
for i in range(<9-11>):
    match i % 6:
        case 0 | 1:
            t.後に戻る()
        case 2:
            t.左を向く()
        case 3:
            t.後に戻る()
        case _:
            t.前に進む()`,
  },
  pythonChallengeI5FirstTrueWins: {
    title: '最初に成り立つ条件だけ',
    program: `t = Turtle(<2-6>, 2)
for n in range(3, 0, -1):
    if n >= 2:
        t.前に進む()
    elif n >= 1:
        t.左を向く()
    else:
        t.後に戻る()
t.前に進む()
t.前に進む()`,
    generation: generation.selection,
  },
  pythonChallengeI5RisingCategories: {
    title: '増えていく番号の三分岐',
    program: `t = Turtle(<1-5>, 5)
for n in range(1, 4):
    if n < 2:
        t.後に戻る()
        t.左を向く()
    elif n == 2:
        t.後に戻る()
    else:
        t.右を向く()
        t.後に戻る()
t.左を向く()`,
    generation: generation.selection,
  },
  pythonChallengeI5TotalSelector: {
    title: '計算した値で選ぶ',
    program: `t = Turtle(<2-6>, 4)
total = 1
for i in range(1, 4):
    total += i
    match total % 3:
        case 1:
            t.後に戻る()
        case _:
            t.右を向く()
t.前に進む()`,
    generation: generation.selection,
  },
  pythonChallengeI5SharedCase: {
    title: '同じ計算をまとめる case',
    program: `x = <4-8>
for n in range(1, 4):
    match n:
        case 1 | 2:
            x -= 2
        case _:
            x += 1
t = Turtle(x, 4)
t.後に戻る()
t.右を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.selection,
  },
  pythonChallengeI5FallbackState: {
    title: '知らない状態からの復帰',
    program: `t = Turtle(<1-5>, 4)
state = 7
for i in range(2):
    match state:
        case 2:
            t.前に進む()
        case _:
            state = 2
            t.左を向く()
t.右を向く()
t.前に進む()`,
    generation: generation.selection,
  },
  pythonChallengeI5TwoActions: {
    title: '一つの case に二つの動き',
    program: `t = Turtle(<1-5>, 3)
for n in range(2):
    match n:
        case 0:
            t.右を向く()
            t.前に進む()
        case _:
            t.左を向く()
            t.後に戻る()
t.左を向く()
t.前に進む()`,
    generation: generation.selection,
  },
  pythonChallengeI5MatchThenIf: {
    title: '選んだ値を if で調べる',
    program: `t = Turtle(<1-5>, 4)
state = 5
for i in range(2):
    match i:
        case 0:
            state = 3
        case _:
            state = 1
    if state < 3:
        t.左を向く()
    t.後に戻る()
t.右を向く()`,
    generation: generation.selection,
  },
  pythonChallengeI5SkippedElif: {
    title: '調べられない elif',
    program: `x = <2-5>
n = 4
if n > 3:
    x += 1
elif n == 4:
    x = 0
else:
    x = 6
y = x - 3
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.左を向く()
t.前に進む()`,
    generation: generation.selection,
  },
  pythonChallengeI5IfInsideCase: {
    title: 'case の中でもう一度選ぶ',
    program: `t = Turtle(<0-4>, 3)
for i in range(3):
    match i % 2:
        case 0:
            if i == 2:
                t.左を向く()
            else:
                t.右を向く()
        case _:
            t.前に進む()
    t.前に進む()
t.後に戻る()`,
    generation: generation.selection,
  },
  pythonChallengeI5StateLoop: {
    title: '移り変わる状態',
    program: `t = Turtle(<2-6>, 1)
state = 1
for i in range(3):
    match state:
        case 1:
            t.左を向く()
            state = 0
        case 0:
            t.前に進む()
            state = 2
        case _:
            t.前に進む()
            state = 1
t.右を向く()`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
