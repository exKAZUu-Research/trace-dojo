import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyWhile1: {
    title: 'while文を使おう(1)',
    program: `亀 = Turtle.new(<0-7>, <0-2>)
i = 0
while i < <3-5>
  亀.前に進む
  i += 1
end`,
  },
  rubyWhile2: {
    title: 'while文を使おう(2)',
    program: `亀 = Turtle.new(<1-4>, <1-4>)
残り = <2-4>
while 残り > 0
  亀.前に進む
  亀.右を向く
  亀.前に進む
  亀.左を向く
  残り -= 1
end`,
  },
  rubyUntil1: {
    title: 'until文を使おう(1)',
    program: `亀 = Turtle.new(<0-2>, <0-7>)
亀.右を向く
x = <0-2>
until x == <4-6>
  亀.前に進む
  x += 1
end`,
  },
  rubyUntil2: {
    title: 'until文を使おう(2)',
    program: `亀 = Turtle.new(<1-4>, <0-3>)
残り = <3-5>
until 残り == 0
  亀.前に進む
  亀.左を向く
  残り -= 1
end
亀.前に進む`,
  },
  rubyTimes1: {
    title: 'timesを使おう(1)',
    program: `亀 = Turtle.new(<0-7>, 0)
<5-7>.times do
  亀.前に進む
end`,
  },
  rubyTimes2: {
    title: 'timesを使おう(2)',
    program: `合計 = 0
<3-5>.times do |i|
  合計 += i
end
亀 = Turtle.new(合計, <0-6>)
亀.前に進む`,
  },
  rubyUpto1: {
    title: 'uptoを使おう(1)',
    program: `亀 = Turtle.new(<0-7>, <0-2>)
<1-3>.upto(<4-6>) do |i|
  亀.前に進む
end`,
  },
  rubyUpto2: {
    title: 'uptoを使おう(2)',
    program: `亀 = Turtle.new(<1-5>, <1-5>)
合計 = 0
1.upto(<3-6>) do |i|
  合計 += i
  亀.前に進む
  亀.右を向く
end
(合計 / 2).times do
  亀.前に進む
  亀.左を向く
end`,
  },
  rubyDownto1: {
    title: 'downtoを使おう(1)',
    program: `亀 = Turtle.new(<0-6>, <0-3>)
<3-5>.downto(<1-3>) do |i|
  亀.前に進む
end
亀.右を向く
亀.前に進む`,
  },
  rubyDownto2: {
    title: 'downtoを使おう(2)',
    program: `a = 0
b = <19-22>
<4-6>.downto(1) do |i|
  a += i
  b -= i
end
亀 = Turtle.new(a % 7, b % 7)
亀.左を向く
亀.前に進む`,
  },
  rubyStep1: {
    title: 'stepを使おう(1)',
    program: `亀 = Turtle.new(<0-7>, <0-3>)
0.step(<4-7>, 2) do |i|
  亀.前に進む
end`,
  },
  rubyStep2: {
    title: 'stepを使おう(2)',
    program: `亀 = Turtle.new(<2-5>, <2-5>)
<6-8>.step(1, -2) do |i|
  亀.前に進む
  亀.左を向く
end`,
  },
  rubyChallengeI3CountdownRetreat: {
    title: 'downto で数えながら戻る',
    program: `t = Turtle.new(<0-6>, <0-4>)
t.前に進む
t.前に進む
t.前に進む
<2-4>.downto(1) do |i|
  t.後に戻る
end
t.右を向く
t.前に進む`,
    generation: generation.loops,
  },
  rubyChallengeI3StrideCounter: {
    title: 'step で二つずつ数える',
    program: `t = Turtle.new(<1-5>, <1-5>)
0.step(<3-6>, 2) do |i|
  t.前に進む
  t.右を向く
end
t.後に戻る`,
    generation: generation.loops,
  },
  rubyChallengeI3ConsumedBudget: {
    title: '二つずつ使う残り',
    program: `t = Turtle.new(<0-6>, <0-3>)
残り = <4-7>
while 残り > 0
  t.前に進む
  残り -= 2
end
t.右を向く
t.前に進む`,
    generation: generation.loops,
  },
  rubyChallengeI3DoublingCounter: {
    title: '倍になるカウンター',
    program: `t = Turtle.new(<0-6>, <0-3>)
n = <1-3>
while n < <8-10>
  t.前に進む
  n *= 2
end
t.右を向く
t.前に進む`,
    generation: generation.loops,
  },
  rubyChallengeI3SharedCounter: {
    title: 'until と while で続けて使うカウンター',
    program: `t = Turtle.new(<0-5>, <0-3>)
n = <3-5>
until n <= 1
  t.前に進む
  n -= 1
end
t.右を向く
while n < 3
  t.前に進む
  n += 1
end`,
    generation: generation.loops,
  },
  rubyChallengeI3ClosingLimit: {
    title: '近づく二つの値',
    program: `t = Turtle.new(<1-7>, <0-3>)
i = 0
上限 = <4-7>
while i < 上限
  t.前に進む
  i += 1
  上限 -= 1
end
t.左を向く
t.前に進む`,
    generation: generation.loops,
  },
  rubyChallengeI3DecreaseFirst: {
    title: '先に減らして進む',
    program: `t = Turtle.new(<2-5>, <2-5>)
残り = <2-4>
while 残り > 0
  残り -= 1
  t.後に戻る
  t.左を向く
end
t.前に進む
t.右を向く`,
    generation: generation.loops,
  },
  rubyChallengeI3RangeEach: {
    title: '範囲の each でくり返す',
    program: `t = Turtle.new(<0-5>, <0-5>)
(<1-3>..<3-5>).each do |i|
  t.前に進む
  t.前に進む
  t.右を向く
end`,
    generation: generation.loops,
  },
  rubyChallengeI3EmptyRange: {
    title: '実行されない区間',
    program: `t = Turtle.new(<0-4>, <0-5>)
t.前に進む
<3-5>.upto(2) do |i|
  t.後に戻る
end
t.右を向く
<2-4>.times do
  t.前に進む
end
t.左を向く`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
