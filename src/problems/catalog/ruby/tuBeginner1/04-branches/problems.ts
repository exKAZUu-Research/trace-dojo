import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyDoubleLoop1: {
    title: '二重ループ(1)',
    program: `t = Turtle.new(<0-4>, <0-4>)
<3-5>.times do
  <2-4>.times do
    t.前に進む
  end
  t.右を向く
end`,
  },
  rubyDoubleLoop2: {
    title: '二重ループ(2)',
    program: `t = Turtle.new(<3-7>, <0-3>)
<3-5>.downto(2) do |i|
  i.times do
    t.前に進む
  end
  t.左を向く
end`,
  },
  rubyDoubleLoop3: {
    title: '二重ループ(3)',
    program: `t = Turtle.new(<0-4>, 0)
<2-4>.times do
  j = 0
  while j < 2
    t.前に進む
    j += 1
  end
  t.右を向く
  t.前に進む
  t.左を向く
end`,
  },
  rubyIf1: {
    title: 'if文を使おう(1)',
    program: `t = Turtle.new(<3-7>, <0-4>)
<6-8>.times do |i|
  t.前に進む
  if i % 3 == 2
    t.左を向く
  end
end`,
  },
  rubyIf2: {
    title: 'if文を使おう(2)',
    program: `t = Turtle.new(<0-4>, <0-5>)
<4-6>.times do |i|
  if i % 2 == 0
    t.右を向く
  else
    t.左を向く
  end
  t.前に進む
end`,
  },
  rubyIf3: {
    title: 'if文を使おう(3)',
    program: `t = Turtle.new(<1-4>, <3-7>)
t.右を向く
<7-9>.times do |i|
  t.前に進む
  t.右を向く if i % 3 == <1-3>
end`,
  },
  rubyUnless1: {
    title: 'unlessを使おう(1)',
    program: `t = Turtle.new(<1-7>, <0-5>)
<5-7>.times do |i|
  t.前に進む
  unless i % 3 == 0
    t.左を向く
  end
end`,
  },
  rubyUnless2: {
    title: 'unlessを使おう(2)',
    program: `t = Turtle.new(<0-5>, <1-6>)
<4-6>.times do |i|
  t.右を向く unless i % 2 == 0
  t.前に進む
end`,
  },
  rubyChallengeI4OuterTotal: {
    title: '外側の番号を足し込む',
    program: `合計 = 14
1.upto(<2-4>) do |i|
  2.times do
    合計 += i
  end
end
t = Turtle.new(合計 % 7, <1-6>)
t.左を向く
t.前に進む`,
    generation: generation.branches,
  },
  rubyChallengeI4MiddleTurn: {
    title: '内側の番号による分岐',
    program: `t = Turtle.new(<1-4>, <1-5>)
2.times do
  <3-5>.times do |j|
    if j == 1
      t.右を向く
    else
      t.前に進む
    end
  end
end
t.後に戻る`,
    generation: generation.branches,
  },
  rubyChallengeI4DecreaseThenTest: {
    title: '減らした直後に判定',
    program: `t = Turtle.new(<1-5>, <2-6>)
n = <3-5>
3.times do
  n -= 1
  if n > 1
    t.後に戻る
  else
    t.右を向く
  end
end
t.前に進む`,
    generation: generation.branches,
  },
  rubyChallengeI4TwoIfs: {
    title: '続けて成り立つ二つの if',
    program: `t = Turtle.new(<3-7>, <3-7>)
残り = 2
<3-5>.times do
  if 残り > 0
    残り -= 1
    t.左を向く
  end
  if 残り == 0
    t.前に進む
  end
end
t.右を向く`,
    generation: generation.branches,
  },
  rubyChallengeI4NestedIf: {
    title: '二段構えの条件',
    program: `t = Turtle.new(<5-7>, <0-7>)
<3-5>.times do |i|
  if i < 2
    if i == 0
      t.左を向く
    else
      t.前に進む
    end
  end
  t.前に進む
end
t.右を向く`,
    generation: generation.branches,
  },
  rubyChallengeI4PlusMinus: {
    title: '増やす回と減らす回',
    program: `x = <3-6>
2.times do |i|
  if i == 1
    x -= 3
  else
    x += 1
  end
end
t = Turtle.new(x, <0-5>)
t.前に進む
t.前に進む
t.右を向く
t.前に進む`,
    generation: generation.branches,
  },
  rubyChallengeI4RememberPrevious: {
    title: '前の回の番号を覚える',
    program: `t = Turtle.new(<2-6>, <1-5>)
前回 = <2-4>
3.times do |i|
  if 前回 == 0
    t.左を向く
  else
    t.前に進む
  end
  前回 = i
end
t.前に進む`,
    generation: generation.branches,
  },
  rubyChallengeI4SkippedCount: {
    title: '飛ばした回を数えない',
    program: `t = Turtle.new(<4-7>, <0-3>)
歩数 = 0
<4-6>.times do |i|
  unless i == 2
    t.前に進む
    歩数 += 1
  end
end
t.右を向く
歩数.times do
  t.後に戻る
end`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
