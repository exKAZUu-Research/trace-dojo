import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyElsif1: {
    title: 'elsifを使おう(1)',
    program: `t = Turtle.new(<3-7>, 1)
<5-8>.times do |i|
  if i < 3
    t.前に進む
  elsif i == 3
    t.右を向く
  else
    t.後に戻る
  end
end`,
  },
  rubyElsif2: {
    title: 'elsifを使おう(2)',
    program: `t = Turtle.new(<0-3>, <0-3>)
<6-9>.times do |i|
  if i % 4 == 0
    t.前に進む
  elsif i % 4 == 1
    t.右を向く
  elsif i % 4 == 2
    t.前に進む
  else
    t.左を向く
  end
end`,
  },
  rubyElsif3: {
    title: 'elsifを使おう(3)',
    program: `t = Turtle.new(<1-6>, <3-7>)
<6-9>.times do |i|
  if i >= 5
    t.後に戻る
  elsif i >= 2
    t.前に進む
  else
    t.右を向く
  end
end`,
  },
  rubyElsif4: {
    title: 'elsifを使おう(4)',
    program: `t = Turtle.new(<3-7>, <3-7>)
<5-8>.times do |i|
  if i % 3 == 0
    t.左を向く
  elsif i % 3 == 1
    t.後に戻る
  end
  t.前に進む
end`,
  },
  rubyCase1: {
    title: 'case文を使おう(1)',
    program: `t = Turtle.new(<4-7>, <1-5>)
<5-8>.times do |i|
  case i
  when 0, 1
    t.前に進む
  when 2
    t.右を向く
  else
    t.後に戻る
  end
end`,
  },
  rubyCase2: {
    title: 'case文を使おう(2)',
    program: `t = Turtle.new(<0-3>, <0-3>)
<6-9>.times do |i|
  case i % 5
  when 1
    t.右を向く
  when 3
    t.左を向く
  else
    t.前に進む
  end
end`,
  },
  rubyCase3: {
    title: 'case文を使おう(3)',
    program: `t = Turtle.new(<1-6>, <0-2>)
<6-9>.times do |i|
  case i
  when 0..2
    t.前に進む
  when 3..4
    t.左を向く
  else
    t.前に進む
  end
end`,
  },
  rubyCase4: {
    title: 'case文を使おう(4)',
    program: `x = <0-3>
y = <1-4>
<4-7>.times do |i|
  case
  when i < 2
    x += 2
  when i == 2
    y += 2
  else
    x -= 1
  end
end
t = Turtle.new(x, y)
t.前に進む`,
  },
  rubyChallengeI5FirstMatchOnly: {
    title: '最初に成り立つ条件だけ',
    program: `t = Turtle.new(<2-6>, <0-3>)
3.downto(0) do |n|
  if n >= 2
    t.前に進む
  elsif n >= 1
    t.左を向く
  else
    t.後に戻る
  end
end
t.前に進む
t.前に進む`,
    generation: generation.selection,
  },
  rubyChallengeI5RemainderOfTotal: {
    title: '合計の余りで選ぶ',
    program: `t = Turtle.new(<2-6>, <3-6>)
total = <6-8>
1.upto(3) do |i|
  total += i
  case total % 3
  when 1
    t.後に戻る
  else
    t.右を向く
  end
end
t.前に進む`,
    generation: generation.selection,
  },
  rubyChallengeI5SharedWhen: {
    title: '二つの番号に同じ計算',
    program: `x = <4-8>
1.upto(3) do |n|
  case n
  when 1, 2
    x -= 2
  else
    x += 1
  end
end
t = Turtle.new(x, <2-5>)
t.後に戻る
t.右を向く
t.前に進む
t.前に進む`,
    generation: generation.selection,
  },
  rubyChallengeI5RangeOfProduct: {
    title: '計算した値が入る範囲',
    program: `x = <0-3>
1.upto(4) do |n|
  case n * 2
  when 0..3
    x += 1
  when 4..6
    x += 2
  else
    x -= 2
  end
end
t = Turtle.new(x, <1-5>)
t.左を向く
t.前に進む`,
    generation: generation.selection,
  },
  rubyChallengeI5FallbackState: {
    title: '想定外の状態からの復帰',
    program: `t = Turtle.new(<1-6>, <3-6>)
state = 7
2.times do
  case state
  when 2
    t.前に進む
  else
    state = 2
    t.左を向く
  end
end
t.右を向く
t.前に進む`,
    generation: generation.selection,
  },
  rubyChallengeI5TwoActionsInWhen: {
    title: '一つの when に二つの動き',
    program: `t = Turtle.new(<1-5>, <2-6>)
2.times do |n|
  case n
  when 0
    t.右を向く
    t.前に進む
  else
    t.左を向く
    t.後に戻る
  end
end
t.左を向く
t.前に進む`,
    generation: generation.selection,
  },
  rubyChallengeI5CaseThenIf: {
    title: '選んだ値を if で調べる',
    program: `t = Turtle.new(<1-6>, <3-7>)
state = 2
2.times do |i|
  case i
  when 0
    state = 3
  else
    state = 1
  end
  if state < 3
    t.左を向く
  end
  t.後に戻る
end
t.右を向く`,
    generation: generation.selection,
  },
  rubyChallengeI5IfInsideWhen: {
    title: 'when の中でもう一度選ぶ',
    program: `t = Turtle.new(<0-4>, <1-4>)
3.times do |i|
  case i % 2
  when 0
    if i == 2
      t.左を向く
    else
      t.右を向く
    end
  else
    t.前に進む
  end
  t.前に進む
end
t.後に戻る`,
    generation: generation.selection,
  },
  rubyChallengeI5StateCycle: {
    title: '三つの状態を巡る',
    program: `t = Turtle.new(<2-7>, <1-5>)
state = 1
3.times do
  case state
  when 1
    t.左を向く
    state = 0
  when 0
    t.前に進む
    state = 2
  else
    t.右を向く
    state = 1
  end
end
t.前に進む`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
