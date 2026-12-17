import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyMultiObject1: {
    title: '複数のオブジェクトを使おう(1)',
    program: `t1 = Turtle.new(<0-3>, 1)
t2 = Turtle.new(<4-7>, 3)
t1.前に進む
t1.右を向く
t1.前に進む
t2.左を向く
t2.前に進む
t2.前に進む`,
  },
  rubyMultiObject2: {
    title: '複数のオブジェクトを使おう(2)',
    program: `t1 = Turtle.new(<1-4>, <0-3>)
t2 = t1
t1.前に進む
t2.右を向く
t2.前に進む
t1.前に進む
t3 = Turtle.new(<5-7>, 6)
t3.後に戻る`,
  },
  rubyMultiObject3: {
    title: '複数のオブジェクトを使おう(3)',
    program: `t1 = Turtle.new(<0-2>, 0)
t2 = Turtle.new(6, <4-7>)
t2.左を向く
t2.左を向く
4.times do |i|
  t1.前に進む
  t2.前に進む
  if i % 2 == 0
    t1.右を向く
    t2.右を向く
  else
    t1.左を向く
    t2.左を向く
  end
end`,
  },
  rubyMultiObject4: {
    title: '複数のオブジェクトを使おう(4)',
    program: `t1 = Turtle.new(<5-7>, 3)
t2 = Turtle.new(<1-4>, 3)
t3 = Turtle.new(6, 0)
t4 = Turtle.new(5, 6)
t5 = Turtle.new(0, 4)
t1.左を向く
while t1.前に進めるか
  while t1.前に進めるか
    t1.前に進む
  end
  t1.左を向く
end`,
  },
  rubyMultiObject5: {
    title: '複数のオブジェクトを使おう(5)',
    program: `def N歩後に戻る(t, n) # atomic
  n.times do
    t.後に戻る
  end
end

turtles = []
3.times do |i|
  turtles << Turtle.new(<4-7> - i * 2, 6)
end
<2-4>.times do
  turtles.each_with_index do |t, j|
    N歩後に戻る(t, j)
  end
end`,
  },
  rubyGarbageCollection1: {
    title: 'ガベージコレクション(1)',
    program: `t1 = Turtle.new(<1-4>, 1)
t1.前に進む
t1.右を向く
t2 = Turtle.new(<4-7>, 4)
t2.前に進む
# どの変数からも参照されなくなった亀は、盤面から消えることとする。
t2 = t1
t2.前に進む`,
  },
  rubyGarbageCollection2: {
    title: 'ガベージコレクション(2)',
    program: `a = Turtle.new(<0-3>, 2)
b = a
a.前に進む
# どの変数からも参照されなくなった亀は、盤面から消えることとする。
a = Turtle.new(<4-7>, 5)
a.後に戻る
b.右を向く
b.前に進む
# どの変数からも参照されなくなった亀は、盤面から消えることとする。
b = a
b.後に戻る`,
  },
  rubyGarbageCollection3: {
    title: 'ガベージコレクション(3)',
    program: `def N回前に進む(t, n)
  n.times do
    t.前に進む
  end
end

def N回右を向く(t, n) # atomic
  n.times do
    t.右を向く
  end
end

def N回左を向く(t, n) # atomic
  n.times do
    t.左を向く
  end
end

turtles = [Turtle.new(<0-3>, 0), Turtle.new(<0-4>, 5)]
turtles.each_with_index do |t, i|
  N回右を向く(t, i)
end
turtles.each do |t|
  N回前に進む(t, 3)
end
# 配列から参照されなくなった亀は、盤面から消えることとする。
turtles[0] = Turtle.new(<0-3>, 1)
# 配列から参照されなくなった亀は、盤面から消えることとする。
turtles[1] = Turtle.new(<4-7>, 6)
turtles.each_with_index do |t, i|
  N回左を向く(t, i)
end
turtles.each do |t|
  N回前に進む(t, 3)
end`,
  },
  rubyGarbageCollection4: {
    title: 'ガベージコレクション(4)',
    program: `turtles = []
5.times do |i|
  turtles << Turtle.new(i + <0-3>, <4-7>)
end
4.times do
  # shift は、配列の先頭の要素を取り除く。
  # どこからも参照されなくなった亀は、盤面から消えることとする。
  turtles.shift
  turtles.each do |t|
    t.後に戻る
  end
end`,
  },
  rubyGarbageCollection5: {
    title: 'ガベージコレクション(5)',
    program: `def 線を描く(x, y, turns, length)
  t = Turtle.new(x, y)
  turns.times do
    t.右を向く
  end
  (length - 1).times do
    t.前に進む
  end
  # 線を描く が終わると変数 t はなくなり、亀も消えることとする。
end

線を描く(6, <0-3>, 3, 7)
線を描く(<0-3>, 6, 2, 7)
t = Turtle.new(<3-6>, 3)`,
  },
  rubyChallengeII1TwoNames: {
    title: '同じ亀を指す二つの名前',
    program: `a = Turtle.new(<1-4>, 2)
b = a
c = Turtle.new(5, <0-3>)
a.前に進む
b.右を向く
a.前に進む
c.左を向く
c.前に進む
b.後に戻る
a.左を向く
b.前に進む
c.後に戻る`,
    generation: generation.arrays,
  },
  rubyChallengeII1SwapNames: {
    title: '多重代入で名前を入れ替える',
    program: `left = Turtle.new(<1-4>, 1)
right = Turtle.new(5, <3-6>)
left.右を向く
right.左を向く
left, right = right, left
left.前に進む
right.後に戻る
left.右を向く
right.左を向く
left.前に進む
right.前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeII1PickedFromArray: {
    title: '配列から選んだ亀と元の名前',
    program: `a = Turtle.new(<0-3>, 3)
b = Turtle.new(5, <1-4>)
pair = [a, b]
selected = pair[1]
selected.左を向く
pair[1].前に進む
pair[0].前に進む
selected.右を向く
pair[1].前に進む
a.右を向く
a.前に進む
b.後に戻る`,
    generation: generation.arrays,
  },
  rubyChallengeII1OverwrittenSlot: {
    title: '上書きした要素と残った名前',
    program: `old = Turtle.new(<0-3>, 2)
replacement = Turtle.new(5, <2-6>)
slots = [old, replacement]
held = slots[0]
slots[0] = replacement
held.前に進む
slots[0].左を向く
slots[0].前に進む
held.右を向く
old.前に進む
replacement.右を向く
slots[1].前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeII1SwitchActive: {
    title: '操る亀を途中で付け替える',
    program: `first = Turtle.new(<1-4>, 1)
second = Turtle.new(5, <3-6>)
active = first
active.前に進む
active.右を向く
active = second
active.左を向く
active.前に進む
first.後に戻る
second.右を向く
active.前に進む
first.左を向く`,
    generation: generation.arrays,
  },
  rubyChallengeII1WaitForRoom: {
    title: '前の亀が空けるマス',
    program: `walker = Turtle.new(2, 1)
blocker = Turtle.new(2, 2)
if walker.前に進めるか
  walker.前に進む
end
blocker.右を向く
<1-5>.times do
  blocker.前に進む
end
if walker.前に進めるか
  walker.前に進む
end
walker.左を向く
<1-3>.times do
  walker.前に進む
end`,
    generation: generation.arrays,
  },
  rubyChallengeII1SameTurtleTwice: {
    title: '同じ亀が二つの要素にある',
    program: `shared = Turtle.new(<0-3>, 2)
separate = Turtle.new(5, <1-4>)
turns = [shared, shared, separate]
turns[0].右を向く
turns[1].右を向く
shared.後に戻る
turns[2].左を向く
separate.前に進む
turns[0].左を向く
shared.前に進む
separate.右を向く
separate.前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeII1LendToMethod: {
    title: 'メソッドに渡した亀',
    program: `def draw(t)
  t.前に進む
  t.右を向く
  t.前に進む
end

a = Turtle.new(<0-3>, 1)
b = Turtle.new(5, <3-6>)
draw(a)
b.左を向く
draw(b)
a.後に戻る
b.右を向く
a.左を向く
a.前に進む`,
    generation: generation.arrays,
  },
  rubyChallengeII1LocalRebind: {
    title: '引数の付け替えは呼び出し元に届かない',
    program: `def shift(selected, other)
  selected.右を向く
  selected = other
  selected.左を向く
  selected.前に進む
end

a = Turtle.new(<0-3>, 2)
b = Turtle.new(5, <1-4>)
shift(a, b)
a.前に進む
b.後に戻る
a.右を向く
a.前に進む
b.左を向く
b.前に進む`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
