import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyMethod1: {
    title: 'メソッドを使おう(1)',
    program: `def 二歩進む(t)
  t.前に進む
  t.前に進む
end

亀 = Turtle.new(<0-4>, 1)
二歩進む(亀)
亀.右を向く
二歩進む(亀)`,
  },
  rubyMethod2: {
    title: 'メソッドを使おう(2)',
    program: `def 進む(t, n)
  n.times do
    t.前に進む
  end
end

亀 = Turtle.new(<1-4>, 0)
進む(亀, <2-5>)
亀.右を向く
進む(亀, 2)`,
  },
  rubyMethod3: {
    title: 'メソッドを使おう(3)',
    program: `def 角を描く(t, a, b)
  a.times do
    t.前に進む
  end
  t.左を向く
  b.times do
    t.前に進む
  end
end

亀 = Turtle.new(<4-7>, 0)
角を描く(亀, 2, <1-3>)
亀.右を向く
角を描く(亀, <1-3>, 2)`,
  },
  rubyMethod4: {
    title: 'メソッドを使おう(4)',
    program: `def 後ろを向く(t)
  t.右を向く
  t.右を向く
end

def 引き返す(t, n)
  後ろを向く(t)
  n.times do
    t.前に進む
  end
end

亀 = Turtle.new(<1-6>, 2)
亀.前に進む
亀.前に進む
引き返す(亀, <3-5>)`,
  },
  rubyMethod5: {
    title: 'メソッドを使おう(5)',
    program: `def 階段を上る(t)
  t.前に進む
  t.右を向く
  t.前に進む
  t.左を向く
end

亀 = Turtle.new(<0-3>, 0)
<3-5>.times do
  階段を上る(亀)
end`,
  },
  rubyReturn1: {
    title: 'return文を使おう(1)',
    program: `def 三を足す(a)
  return a + 3
end

亀 = Turtle.new(<0-3>, 0)
歩数 = 三を足す(<1-4>)
歩数.times do
  亀.前に進む
end`,
  },
  rubyReturn2: {
    title: 'return文を使おう(2)',
    program: `def 進む(t, n)
  n.times do
    t.前に進む
  end
end

def 半分(a)
  a / 2
end

亀 = Turtle.new(<0-2>, 0)
歩数 = 半分(<10-14>)
進む(亀, 歩数)
亀.右を向く
歩数 = 半分(歩数 + 4)
進む(亀, 歩数)
亀.右を向く
歩数 = 半分(歩数 + 2)
進む(亀, 歩数)`,
  },
  rubyReturn3: {
    title: 'return文を使おう(3)',
    program: `def 偶数か(n)
  n % 2 == 0
end

亀 = Turtle.new(<1-4>, 1)
<4-6>.times do |i|
  if 偶数か(i)
    亀.前に進む
  else
    亀.右を向く
  end
end`,
  },
  rubyReturn4: {
    title: 'return文を使おう(4)',
    program: `def 進む(t, n)
  return if n <= 0
  n.times do
    t.前に進む
  end
end

亀 = Turtle.new(<2-5>, 2)
<3-5>.times do |i|
  進む(亀, i)
  亀.右を向く
end`,
  },
  rubyReturn5: {
    title: 'return文を使おう(5)',
    program: `def 進む(t, n)
  n.times do
    t.前に進む
  end
end

def 差(a, b)
  a - b
end

亀 = Turtle.new(<0-2>, 0)
4.times do |i|
  進む(亀, 差(<5-7>, i))
  亀.右を向く
end`,
  },
  rubyChallengeI7ParameterCopy: {
    title: '引数を書き換えたとき',
    program: `def 多めに進む(t, n)
  n += 1
  n.times do
    t.前に進む
  end
end

亀 = Turtle.new(<1-3>, 1)
歩数 = <2-5>
多めに進む(亀, 歩数)
亀.右を向く
歩数.times do
  亀.前に進む
end`,
    generation: generation.methods,
  },
  rubyChallengeI7ReturnedRest: {
    title: '動いてから残りを返す',
    program: `def 使う(t, 残り)
  t.後に戻る
  t.後に戻る
  残り - 2
end

亀 = Turtle.new(<3-6>, 5)
残り = 使う(亀, <4-6>)
亀.左を向く
残り.times do
  亀.前に進む
end`,
    generation: generation.methods,
  },
  rubyChallengeI7ArgumentPosition: {
    title: '名前ではなく順番で渡る引数',
    program: `def 置く(y, x)
  Turtle.new(x, y)
end

x = <0-3>
y = <4-7>
亀 = 置く(x, y)
別の亀 = 置く(y, x)
亀.左を向く
亀.前に進む
別の亀.右を向く
別の亀.前に進む`,
    generation: generation.methods,
  },
  rubyChallengeI7SeparateLocals: {
    title: 'メソッドの中と外の同じ名前',
    program: `def 歩く(t)
  回数 = 3
  回数.times do
    t.前に進む
  end
end

亀 = Turtle.new(<2-6>, 0)
回数 = <1-3>
歩く(亀)
亀.左を向く
回数.times do
  亀.前に進む
end`,
    generation: generation.methods,
  },
  rubyChallengeI7ReturnInLoop: {
    title: '繰り返しの途中で戻るメソッド',
    program: `def 数えて進む(t, n)
  n.times do |i|
    if i == 2
      return i
    end
    t.前に進む
  end
  t.右を向く
end

亀 = Turtle.new(<2-6>, 1)
進んだ数 = 数えて進む(亀, <4-6>)
亀.右を向く
進んだ数.times do
  亀.後に戻る
end`,
    generation: generation.methods,
  },
  rubyChallengeI7RepeatedReturn: {
    title: '戻り値で変数を更新し続ける',
    program: `def 倍にする(n)
  n * 2
end

亀 = Turtle.new(<0-3>, 6)
歩数 = 1
歩数 = 倍にする(歩数)
歩数.times do
  亀.後に戻る
end
亀.右を向く
歩数 = 倍にする(歩数)
歩数.times do
  亀.前に進む
end`,
    generation: generation.methods,
  },
  rubyChallengeI7PredicateLoop: {
    title: '判定メソッドで続ける繰り返し',
    program: `def まだか(n, 目標)
  n < 目標
end

亀 = Turtle.new(<0-4>, 1)
n = 0
while まだか(n, <2-5>)
  亀.前に進む
  n += 1
end
亀.右を向く
亀.前に進む`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
