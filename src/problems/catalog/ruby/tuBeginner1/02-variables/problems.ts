import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubySquare: {
    title: '図形を描こう(1)',
    program: `亀 = Turtle.new(<0-6>, <0-6>)
亀.前に進む
亀.右を向く
亀.前に進む
亀.右を向く
亀.前に進む
亀.右を向く`,
  },
  rubyRectangle: {
    title: '図形を描こう(2)',
    program: `亀 = Turtle.new(<0-6>, <0-5>)
亀.前に進む
亀.前に進む
亀.右を向く
亀.前に進む
亀.右を向く
亀.前に進む
亀.前に進む
亀.右を向く
亀.前に進む`,
  },
  rubyBackwardSquare: {
    title: '図形を描こう(3)',
    program: `亀 = Turtle.new(<0-6>, <1-7>)
亀.後に戻る
亀.左を向く
亀.後に戻る
亀.左を向く
亀.後に戻る
亀.左を向く
亀.後に戻る`,
  },
  rubyVariable: {
    title: '変数を使おう(1)',
    program: `x = <0-7>
亀 = Turtle.new(x, <0-6>)
亀.前に進む`,
  },
  rubyReassignment: {
    title: '変数を使おう(2)',
    program: `y = <2-7>
y = y - 1
亀 = Turtle.new(<0-7>, y)
亀.後に戻る`,
  },
  rubyExpression: {
    title: '変数を使おう(3)',
    program: `x = <1-4>
y = x * 2 - 1
亀 = Turtle.new(x, y)
亀.右を向く
亀.前に進む`,
  },
  rubyQuotientRemainder: {
    title: '変数を使おう(4)',
    program: `total = <8-27>
x = total / 4
y = total % 4
亀 = Turtle.new(x, y)
亀.前に進む`,
  },
  rubySwap: {
    title: '変数を使おう(5)',
    program: `x, y = <0-3>, <4-7>
x, y = y, x
亀 = Turtle.new(x, y)
亀.左を向く
亀.前に進む`,
  },
  rubyCompoundAssignment: {
    title: '変数を使おう(6)',
    program: `n = <1-5>
n *= 3
n -= 2
n /= 2
亀 = Turtle.new(n, <0-6>)
亀.前に進む`,
  },
  rubyModuloChain: {
    title: '変数を使おう(7)',
    program: `x = <0-5>
y = (x * 4) + 3
z = (y * 3) - (x * 2)
x = ((z / 5) + x) % 7
y = ((x * 2) + y) % 7
亀 = Turtle.new(x, y)
亀.右を向く`,
  },
  rubyChallengeI2CopyThenChange: {
    title: '写してから変える座標',
    program: `x = <1-4>
y = x
x += 2
t = Turtle.new(x, y)
t.前に進む
t.左を向く
t.前に進む
t.後に戻る
t.右を向く
t.前に進む`,
    generation: generation.variables,
  },
  rubyChallengeI2ParallelAssignment: {
    title: '右辺を先に計算する多重代入',
    program: `x = <1-4>
y = <2-5>
x, y = y, x + 1
t = Turtle.new(x, y)
t.右を向く
t.前に進む
t.左を向く
t.前に進む`,
    generation: generation.variables,
  },
  rubyChallengeI2ConstructionSnapshot: {
    title: '作った後の座標',
    program: `x = <0-3>
y = <0-5>
t = Turtle.new(x, y)
x += 2
y += 1
u = Turtle.new(x, y)
t.前に進む
u.右を向く
u.前に進む`,
    generation: generation.variables,
  },
  rubyChallengeI2DivisionOrder: {
    title: '割る順番',
    program: `n = <3-10>
x = n / 2
x += 1
y = (n + 1) / 2
t = Turtle.new(x, y)
t.左を向く
t.前に進む
t.右を向く
t.前に進む
t.後に戻る`,
    generation: generation.variables,
  },
  rubyChallengeI2UpdatedValue: {
    title: '更新した値を使う',
    program: `x = <1-4>
y = <6-9>
x += 2
y -= x
x -= 1
t = Turtle.new(x, y)
t.前に進む
t.右を向く
t.前に進む
t.前に進む`,
    generation: generation.variables,
  },
  rubyChallengeI2MergedCalculation: {
    title: '合流する計算',
    program: `base = <2-5>
left = base + 1
right = base * 2
x = right - left
y = right / base
t = Turtle.new(x, y)
t.前に進む
t.右を向く
t.前に進む
t.後に戻る`,
    generation: generation.variables,
  },
  rubyChallengeI2SavedBeforeOverwrite: {
    title: '上書きの前に保存した値',
    program: `c = <2-5>
saved = c + 1
c *= 2
c = saved - 2
t = Turtle.new(c, saved)
t.右を向く
t.前に進む
t.左を向く
t.前に進む
t.後に戻る`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
