import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyArray1: {
    title: '配列を使おう(1)',
    program: `亀 = Turtle.new(<3-6>, 3)
歩数 = [1, 2, <1-4>]
歩数.each do |n|
  n.times do
    亀.前に進む
  end
  亀.左を向く
end`,
  },
  rubyArray2: {
    title: '配列を使おう(2)',
    program: `歩数 = [<3-6>, 3, <2-5>, 2]
亀 = Turtle.new(<0-4>, 1)
歩数.length.times do |i|
  歩数[i].times do
    亀.前に進む
  end
  亀.右を向く
end`,
  },
  rubyArray3: {
    title: '配列を使おう(3)',
    program: `歩数 = [2, <1-4>, 1]
歩数[0] = 歩数[1] + 1
亀 = Turtle.new(<0-3>, 0)
歩数.each do |n|
  n.times do
    亀.前に進む
  end
  亀.右を向く
end`,
  },
  rubyArray4: {
    title: '配列を使おう(4)',
    program: `歩数 = [<1-3>]
歩数.push(<1-3>)
歩数 << 2
亀 = Turtle.new(<0-4>, 2)
歩数.each do |n|
  n.times do
    亀.前に進む
  end
  亀.右を向く
end`,
  },
  rubyArray5: {
    title: '配列を使おう(5)',
    program: `亀 = Turtle.new(<0-4>, 0)
命令 = [0, 3, 0, 1, 3, 0, 2, 0]
歩数 = 1
命令.each do |c|
  case c
  when 0
    歩数.times do
      亀.前に進む
    end
  when 1
    亀.右を向く
  when 2
    亀.左を向く
  when 3
    歩数 += 1
  end
end`,
  },
  rubyString1: {
    title: '文字列を使おう(1)',
    program: `亀 = Turtle.new(<2-6>, 1)
命令 = "flffbrf"
命令.each_char do |c|
  if c == "f"
    亀.前に進む
  elsif c == "b"
    亀.後に戻る
  elsif c == "r"
    亀.右を向く
  else
    亀.左を向く
  end
end`,
  },
  rubyString2: {
    title: '文字列を使おう(2)',
    program: `亀 = Turtle.new(<1-4>, 3)
命令 = "rffblf"
命令.length.times do |i|
  case 命令[i]
  when "f"
    亀.前に進む
  when "b"
    亀.後に戻る
  when "r"
    亀.右を向く
  when "l"
    亀.左を向く
  end
end`,
  },
  rubyString3: {
    title: '文字列を使おう(3)',
    program: `def 動く(t, 合図)
  if 合図 == "go"
    t.前に進む
  elsif 合図 == "turn"
    t.左を向く
  end
end

亀 = Turtle.new(<2-6>, 1)
合図の列 = ["go", "turn", "stop", "go"]
合図の列.each do |合図|
  動く(亀, 合図)
end`,
  },
  rubyString4: {
    title: '文字列を使おう(4)',
    program: `前半 = "ab"
後半 = "cde"
全体 = 前半 + 後半
亀 = Turtle.new(<0-3>, <0-2>)
全体.length.times do
  亀.前に進む
end
亀.右を向く
前半.length.times do
  亀.前に進む
end`,
  },
  rubyString5: {
    title: '文字列を使おう(5)',
    program: `亀 = Turtle.new(<0-5>, <0-3>)
文 = "abcd,ab,abc,a"
文.split(",").each do |語|
  語.length.times do
    亀.前に進む
  end
  亀.右を向く
end`,
  },
  rubyChallengeI8ReverseRead: {
    title: '後ろから読む配列',
    program: `値 = [<5-8>, 6, 4]
x = 0
値.reverse_each do |v|
  x = v - x
end
亀 = Turtle.new(x, <1-5>)
亀.前に進む
亀.左を向く
亀.前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeI8NeighborCompare: {
    title: '隣の値を比べる',
    program: `亀 = Turtle.new(<2-6>, 2)
値 = [5, 2, 4, <0-3>]
(値.length - 1).times do |i|
  if 値[i] > 値[i + 1]
    亀.左を向く
  end
  亀.前に進む
end`,
    generation: generation.arrays,
  },
  rubyChallengeI8FindPosition: {
    title: '最初に見つかる位置',
    program: `値 = [1, 5, 3, 3]
x = 値.index(3)
亀 = Turtle.new(x, <2-6>)
亀.後に戻る
亀.右を向く
亀.前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeI8CopyValue: {
    title: '要素を写してから変える',
    program: `値 = [4, <1-4>]
写し = 値[1]
写し += 2
亀 = Turtle.new(値[1], 写し)
亀.右を向く
亀.前に進む
亀.前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeI8CountChar: {
    title: '文字を数える',
    program: `文字列 = "banana"
数 = 0
文字列.each_char do |c|
  if c == "a"
    数 += 1
  end
end
亀 = Turtle.new(数, <2-6>)
亀.後に戻る
亀.右を向く
亀.前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeI8ReversedString: {
    title: '逆にした文字列',
    program: `亀 = Turtle.new(<2-6>, 4)
"xxo".reverse.each_char do |c|
  if c == "o"
    亀.右を向く
  else
    亀.後に戻る
  end
end
亀.左を向く
亀.前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeI8TotalLength: {
    title: '単語の長さの合計',
    program: `単語 = ["sky", "by"]
合計 = 0
単語.each do |w|
  合計 += w.length
end
亀 = Turtle.new(合計, <1-5>)
亀.左を向く
亀.前に進む
亀.前に進む
亀.右を向く`,
    generation: generation.arrays,
  },
  rubyChallengeI8StopAtComma: {
    title: '区切りで止める',
    program: `文字列 = "ab,cd"
数 = 0
文字列.each_char do |c|
  break if c == ","
  数 += 1
end
亀 = Turtle.new(数, <2-6>)
亀.後に戻る
亀.右を向く
亀.前に進む`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
