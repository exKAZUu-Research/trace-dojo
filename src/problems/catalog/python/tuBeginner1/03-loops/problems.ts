import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonWhile1: {
    title: 'while文を使おう(1)',
    program: `亀 = Turtle(<1-5>, 1)
残り = <3-6>
while 残り > 0:
    亀.前に進む()
    残り -= 1`,
  },
  pythonWhile2: {
    title: 'while文を使おう(2)',
    program: `亀 = Turtle(<2-5>, 6)
i = <0-2>
while i < <4-6>:
    亀.後に戻る()
    i += 1`,
  },
  pythonWhile3: {
    title: 'while文を使おう(3)',
    program: `亀 = Turtle(<0-5>, <1-5>)
i = 0
while i < 2:
    i += 1
    亀.右を向く()
    亀.前に進む()`,
  },
  pythonWhile4: {
    title: 'while文を使おう(4)',
    program: `亀 = Turtle(<1-4>, <1-4>)
i = 5
while i > 2:
    亀.前に進む()
    亀.前に進む()
    亀.右を向く()
    i -= 1`,
  },
  pythonWhile5: {
    title: 'while文を使おう(5)',
    program: `亀 = Turtle(<4-7>, <0-3>)
i = 0
while i < 2:
    亀.前に進む()
    亀.左を向く()
    亀.前に進む()
    亀.右を向く()
    i += 1`,
  },
  pythonFor1: {
    title: 'for文を使おう(1)',
    program: `亀 = Turtle(<1-6>, <0-2>)
for i in range(<4-6>):
    亀.前に進む()`,
  },
  pythonFor2: {
    title: 'for文を使おう(2)',
    program: `亀 = Turtle(<1-4>, 5)
for i in range(<0-2>, <4-6>):
    亀.後に戻る()`,
  },
  pythonFor3: {
    title: 'for文を使おう(3)',
    program: `亀 = Turtle(<1-5>, <1-5>)
for i in range(2):
    亀.後に戻る()
    亀.左を向く()`,
  },
  pythonFor4: {
    title: 'for文を使おう(4)',
    program: `亀 = Turtle(<2-5>, <1-4>)
for i in range(1, 3):
    亀.前に進む()
    亀.左を向く()
亀.後に戻る()
亀.右を向く()`,
  },
  pythonFor5: {
    title: 'for文を使おう(5)',
    program: `total = 0
for i in range(1, <4-7>):
    total += i
total //= 3
亀 = Turtle(total, <1-5>)
亀.左を向く()
亀.前に進む()`,
  },
  pythonFor6: {
    title: 'for文を使おう(6)',
    program: `a = <1-6>
b = <48-54>
for i in range(<3-5>, 0, -1):
    a += i * 2
    b -= i
a //= 5
b //= 3
亀 = Turtle(a % 6, b % 6)
亀.左を向く()
亀.前に進む()`,
  },
  pythonFor7: {
    title: 'for文を使おう(7)',
    program: `亀 = Turtle(<2-5>, <0-4>)
total = 0
for i in range(1, <5-7>):
    total += i
    亀.前に進む()
    亀.右を向く()
for j in range(total // 3):
    亀.前に進む()
    亀.前に進む()
    亀.左を向く()`,
  },
  pythonChallengeI3CountdownAdvance: {
    title: '数え下ろす range',
    program: `t = Turtle(<2-6>, <3-7>)
t.後に戻る()
t.後に戻る()
t.後に戻る()
for i in range(2, 0, -1):
    t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.loops,
  },
  pythonChallengeI3OddCounter: {
    title: '飛び飛びに数える range',
    program: `t = Turtle(<2-6>, <1-5>)
for i in range(1, 7, 2):
    t.後に戻る()
    t.右を向く()
t.前に進む()
t.左を向く()`,
    generation: generation.loops,
  },
  pythonChallengeI3SpendTwo: {
    title: '使うと減る予算',
    program: `t = Turtle(<2-6>, <0-4>)
budget = 7
while budget > 1:
    t.前に進む()
    budget -= 2
t.左を向く()
t.前に進む()`,
    generation: generation.loops,
  },
  pythonChallengeI3SubtractedOrigin: {
    title: '引き続けて決まる出発点',
    program: `total = <9-13>
for i in range(1, 4):
    total -= i
x = total - 3
t = Turtle(x, total)
t.後に戻る()
t.右を向く()`,
    generation: generation.loops,
  },
  pythonChallengeI3HalvingStop: {
    title: '割って減らすカウンター',
    program: `t = Turtle(<2-6>, <4-7>)
n = 8
while n > 1:
    t.後に戻る()
    n //= 2
t.左を向く()
t.前に進む()`,
    generation: generation.loops,
  },
  pythonChallengeI3UpAndDown: {
    title: '数え上げてから数え下ろす',
    program: `t = Turtle(<2-6>, <0-4>)
n = 0
while n < 2:
    t.前に進む()
    n += 1
t.左を向く()
while n > 0:
    t.前に進む()
    n -= 1`,
    generation: generation.loops,
  },
  pythonChallengeI3MeetingValues: {
    title: '上と下から近づく',
    program: `t = Turtle(<1-5>, <2-6>)
low = 0
high = 4
while low < high:
    t.後に戻る()
    low += 1
    high -= 1
t.右を向く()
t.前に進む()`,
    generation: generation.loops,
  },
  pythonChallengeI3DecreaseFirst: {
    title: '先に減らす while',
    program: `t = Turtle(<1-5>, <1-5>)
remaining = 2
while remaining > 0:
    remaining -= 1
    t.前に進む()
    t.右を向く()
t.後に戻る()
t.左を向く()`,
    generation: generation.loops,
  },
  pythonChallengeI3EvenTotal: {
    title: '合計の商と余り',
    program: `total = <1-6>
for i in range(3):
    total += i * 2
x = total % 5
y = total // 5
t = Turtle(x, y)
t.前に進む()
t.左を向く()`,
    generation: generation.loops,
  },
  pythonChallengeI3EmptyRange: {
    title: '空っぽの range',
    program: `t = Turtle(<3-7>, <1-5>)
t.後に戻る()
for i in range(3, 3):
    t.前に進む()
t.左を向く()
for j in range(3):
    t.前に進む()
t.右を向く()`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
