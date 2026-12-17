import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyBreak1: {
    title: 'breakを使おう(1)',
    program: `t = Turtle.new(<0-3>, <1-6>)
t.右を向く
loop do
  break unless t.前に進めるか
  t.前に進む
end`,
  },
  rubyBreak2: {
    title: 'breakを使おう(2)',
    program: `t = Turtle.new(<1-6>, <0-3>)
<5-8>.times do |i|
  break if i == <2-4>
  t.前に進む
end`,
  },
  rubyBreak3: {
    title: 'breakを使おう(3)',
    program: `t = Turtle.new(<1-3>, <1-3>)
4.times do
  loop do
    t.前に進む
    break unless t.前に進めるか
  end
  t.左を向く
end`,
  },
  rubyBreak4: {
    title: 'breakを使おう(4)',
    program: `t = Turtle.new(<2-5>, <2-5>)
loop do
  break unless t.前に進めるか
  t.前に進む
  t.左を向く
  break unless t.前に進めるか
  t.前に進む
  t.右を向く
end`,
  },
  rubyNext1: {
    title: 'nextを使おう(1)',
    program: `t = Turtle.new(<1-6>, <0-2>)
<4-7>.times do |i|
  next if i == 2
  t.前に進む
end`,
  },
  rubyNext2: {
    title: 'nextを使おう(2)',
    program: `t = Turtle.new(<2-5>, <2-5>)
<5-8>.times do |i|
  if i % 3 == 1
    t.左を向く
    next
  end
  t.前に進む
end`,
  },
  rubyNext3: {
    title: 'nextを使おう(3)',
    program: `t = Turtle.new(<0-4>, <0-4>)
3.times do |i|
  4.times do |j|
    next if j == i
    t.前に進む
  end
  t.右を向く
end`,
  },
  rubyNext4: {
    title: 'nextを使おう(4)',
    program: `t = Turtle.new(<1-6>, <1-3>)
n = 0
while n < <4-7>
  n += 1
  next if n % 2 == 0
  t.前に進む
end`,
  },
  rubyChallengeI6ThresholdBreak: {
    title: '合計が届いたら終了',
    program: `total = <6-10>
1.upto(5) do |i|
  total -= i
  break if total <= 3
end
t = Turtle.new(total, <1-6>)
t.右を向く
t.前に進む
t.前に進む`,
    generation: generation.jumps,
  },
  rubyChallengeI6ShrinkingInnerLoop: {
    title: '短くなる内側の繰り返し',
    program: `t = Turtle.new(<2-7>, <1-3>)
2.times do |i|
  4.times do |j|
    t.前に進む
    break if j == 1 - i
  end
  t.左を向く
end
t.後に戻る`,
    generation: generation.jumps,
  },
  rubyChallengeI6SkippedSubtraction: {
    title: '引かない回がある引き算',
    program: `total = <8-12>
1.upto(4) do |i|
  next if i == 3
  total -= i
end
t = Turtle.new(total, <2-6>)
t.右を向く
t.前に進む`,
    generation: generation.jumps,
  },
  rubyChallengeI6SkipAndQuit: {
    title: 'next と break を一つのループに',
    program: `t = Turtle.new(<2-7>, <1-4>)
6.times do |i|
  next if i == 0
  break if i == 3
  t.前に進む
end
t.左を向く
t.前に進む`,
    generation: generation.jumps,
  },
  rubyChallengeI6TurnAtWall: {
    title: '壁の手前で向きを変えて抜ける',
    program: `t = Turtle.new(<2-6>, <1-6>)
t.右を向く
5.times do
  unless t.前に進めるか
    t.左を向く
    break
  end
  t.前に進む
end
t.前に進む
t.左を向く`,
    generation: generation.jumps,
  },
  rubyChallengeI6CaseThenBreak: {
    title: 'case の後でループを抜ける',
    program: `t = Turtle.new(<1-6>, <1-5>)
5.times do |i|
  case i
  when 0
    t.左を向く
  else
    t.前に進む
  end
  break if i == 2
  t.左を向く
end`,
    generation: generation.jumps,
  },
  rubyChallengeI6StopFlag: {
    title: '印を立てて外側も止める',
    program: `t = Turtle.new(<0-4>, <0-4>)
stop = false
4.times do |i|
  3.times do |j|
    if i + j == <3-6>
      stop = true
      break
    end
    t.前に進む
  end
  break if stop
  t.右を向く
end`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
