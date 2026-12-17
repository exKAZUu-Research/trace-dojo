import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonSquare1: {
    title: '図形を描こう(1)',
    program: `亀 = Turtle(<0-5>, <0-5>)
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()`,
  },
  pythonSquare2: {
    title: '図形を描こう(2)',
    program: `亀 = Turtle(<2-5>, <2-6>)
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()`,
  },
  pythonSquare3: {
    title: '図形を描こう(3)',
    program: `亀 = Turtle(<1-4>, <2-5>)
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()`,
  },
  pythonSquare4: {
    title: '図形を描こう(4)',
    program: `亀 = Turtle(<0-4>, <1-5>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()`,
  },
  pythonVariable: {
    title: '変数を使おう(1)',
    program: `y = <1-6>
亀 = Turtle(<1-6>, y)
亀.右を向く()
亀.後に戻る()`,
  },
  pythonVariable2: {
    title: '変数を使おう(2)',
    program: `b = <1-4>
b = b + 2
亀 = Turtle(b, <1-5>)
亀.後に戻る()`,
  },
  pythonVariable3: {
    title: '変数を使おう(3)',
    program: `y = <2-6>
y = y - 1
x = y + 2
亀 = Turtle(x, y)
亀.左を向く()
亀.前に進む()`,
  },
  pythonVariable4: {
    title: '変数を使おう(4)',
    program: `a = <1-4>
a = a * 2
b = a - 1
亀 = Turtle(b, a - 2)
亀.右を向く()
亀.前に進む()`,
  },
  pythonVariable5: {
    title: '変数を使おう(5)',
    program: `x = <2-6>
x += 3
y = x * 2
y //= 4
亀 = Turtle(x - 4, y)
亀.右を向く()
亀.前に進む()`,
  },
  pythonVariable6: {
    title: '変数を使おう(6)',
    program: `p = <1-4>
q = p + 2
r = q * 2 - 5
亀 = Turtle(q, r)
亀.左を向く()
亀.前に進む()`,
  },
  pythonVariable7: {
    title: '変数を使おう(7)',
    program: `x = <1-3>
y = (x * 3) - <1-4>
z = (x + y) // 2
x = z + 1
亀 = Turtle(x, y)
亀.右を向く()
亀.前に進む()`,
  },
  pythonVariable8: {
    title: '変数を使おう(8)',
    program: `x = <1-3>
y = (x * 4) + <1-5>
z = (y * 2) - x
x = z // 5
y = (y + z) % 6
亀 = Turtle(x, y)
亀.後に戻る()`,
  },
  pythonVariable9: {
    title: '変数を使おう(9)',
    program: `x = <1-4>
y = (x * 3) + 2
z = (y * 2) - (x * 4)
x = ((z // 3) + x) % 6
y = (x + y) % 6
亀 = Turtle(x, y)
亀.右を向く()
亀.前に進む()`,
  },
  pythonVariable10: {
    title: '変数を使おう(10)',
    program: `x = <1-4>
y = (x * 4) - 1
z = y + (x * 2)
w = (z - x) % 4
x = ((z // 2) + w) % 6
y = ((x * 2) + y) % 5
亀 = Turtle(x, y)
亀.右を向く()
亀.前に進む()`,
  },
  pythonChallengeI2CopiedHeight: {
    title: '写した後で下げる高さ',
    program: `y = <3-6>
x = y
y -= <2-4>
t = Turtle(x, y)
t.前に進む()
t.右を向く()
t.前に進む()
t.後に戻る()
t.左を向く()
t.前に進む()`,
    generation: generation.variables,
  },
  pythonChallengeI2SwapAtOnce: {
    title: '一行で入れ替える座標',
    program: `x = <4-7>
y = <1-4>
x, y = y, x
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()
t.後に戻る()
t.後に戻る()`,
    generation: generation.variables,
  },
  pythonChallengeI2KeptValue: {
    title: '取っておいた値から作り直す',
    program: `value = <4-8>
kept = value - 4
value //= 2
value = kept + 3
t = Turtle(kept, value)
t.後に戻る()
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
    generation: generation.variables,
  },
  pythonChallengeI2QuotientRemainder: {
    title: '四で割った商と余り',
    program: `total = <13-19>
x = total // 4
y = total % 4
total += y
t = Turtle(x, y)
t.前に進む()
t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.variables,
  },
  pythonChallengeI2LateChange: {
    title: '出発後に変わった変数',
    program: `x = <3-7>
y = <2-5>
t = Turtle(x, y)
x -= 3
y = x
t.左を向く()
t.前に進む()
t.前に進む()
t.左を向く()
t.前に進む()`,
    generation: generation.variables,
  },
  pythonChallengeI2TwoBranches: {
    title: '分かれた計算が出会う',
    program: `base = <2-7>
left = base * 2
right = base + 2
x = left - right
y = right - x
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.左を向く()
t.後に戻る()`,
    generation: generation.variables,
  },
  pythonChallengeI2HeightFirst: {
    title: '高さを先に決め直す',
    program: `x = <1-5>
y = 5
y = x + 2
x = y - 3
t = Turtle(x, y)
t.後に戻る()
t.右を向く()
t.前に進む()
t.左を向く()
t.前に進む()`,
    generation: generation.variables,
  },
  pythonChallengeI2MultiplyOrder: {
    title: '割ってから掛ける、掛けてから割る',
    program: `n = <3-9>
x = n // 3
x *= 2
y = n * 2 // 3
t = Turtle(x, y)
t.左を向く()
t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.variables,
  },
  pythonChallengeI2ChainedUpdate: {
    title: '増えた値で減らす',
    program: `x = <5-8>
y = <0-3>
y += 3
x -= y
y -= 2
t = Turtle(x, y)
t.右を向く()
t.前に進む()
t.前に進む()
t.左を向く()`,
    generation: generation.variables,
  },
  pythonChallengeI2SavedMiddle: {
    title: '途中で保存した値',
    program: `value = <5-8>
value -= 4
saved = value
value += <1-4>
t = Turtle(saved, value)
t.左を向く()
t.前に進む()
t.左を向く()
t.前に進む()
t.前に進む()`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
