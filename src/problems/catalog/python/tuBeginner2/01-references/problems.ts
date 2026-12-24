import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonMultiObject1: {
    title: '複数のオブジェクトを使おう(1)',
    program: `t1 = Turtle(<1-4>, 4)
t2 = Turtle(5, <0-3>)
t1.左を向く()
t1.前に進む()
t2.前に進む()
t2.左を向く()`,
  },
  pythonMultiObject2: {
    title: '複数のオブジェクトを使おう(2)',
    program: `t1 = Turtle(<3-6>, 1)
t1.左を向く()
t1.前に進む()
t2 = Turtle(<1-3>, 4)
t2.後に戻る()
t2.右を向く()
t2.前に進む()`,
  },
  pythonMultiObject3: {
    title: '複数のオブジェクトを使おう(3)',
    program: `t1 = Turtle(<0-3>, 1)
t2 = Turtle(<3-6>, 5)
t3 = Turtle(6, 2)

t1.右を向く()
t1.前に進む()
t1.前に進む()

t2.左を向く()
t2.前に進む()
t2.前に進む()

t3.左を向く()
t3.左を向く()
t3.後に戻る()`,
  },
  pythonMultiObject4: {
    title: '複数のオブジェクトを使おう(4)',
    program: `t1 = Turtle(<1-4>, 0)
t2 = Turtle(<2-5>, 6)

t2.左を向く()
t2.左を向く()

for i in range(5):
    t1.前に進む()
    t2.前に進む()
    if i % 2 == 0:
        t1.右を向く()
        t2.右を向く()
    else:
        t1.左を向く()
        t2.左を向く()`,
  },
  pythonMultiObject5: {
    title: '複数のオブジェクトを使おう(5)',
    program: `t1 = Turtle(4, 2)
t2 = Turtle(4, 4)
t3 = Turtle(<0-3>, 3)
t4 = Turtle(0, 4)
t5 = Turtle(6, 6)

while t1.前に進めるか():
    while t1.前に進めるか():
        t1.前に進む()
    t1.左を向く()`,
  },
  pythonMultiObject6: {
    title: '複数のオブジェクトを使おう(6)',
    program: `def N歩後に戻る(t, n):  # atomic
    for i in range(n):
        t.後に戻る()

turtles = []
for i in range(3):
    turtles.append(Turtle(<5-7> - i * 2, 6))

for i in range(<2-4>):
    for j in range(len(turtles)):
        N歩後に戻る(turtles[j], j)`,
  },
  pythonGarbageCollection1: {
    title: 'ガベージコレクション(1)',
    program: `t1 = Turtle(<3-6>, 4)
t1.左を向く()
t1.前に進む()
t2 = Turtle(<0-3>, 1)
t2.前に進む()
# どの変数からも参照されなくなった亀は、盤面から消えることとする。
t1 = t2
t1.前に進む()`,
  },
  pythonGarbageCollection2: {
    title: 'ガベージコレクション(2)',
    program: `t1 = Turtle(<0-3>, 5)
t2 = Turtle(3, 3)
t3 = Turtle(<4-7>, 1)

t1.後に戻る()
t2.後に戻る()
t3.後に戻る()

# どの変数からも参照されなくなった亀は、盤面から消えることとする。
t1 = t3
# どの変数からも参照されなくなった亀は、盤面から消えることとする。
t2 = t1

t1.左を向く()
t2.前に進む()
t3.前に進む()`,
  },
  pythonGarbageCollection3: {
    title: 'ガベージコレクション(3)',
    program: `def N回前に進む(t, n):  # atomic
    for i in range(n):
        t.前に進む()

def N回右を向く(t, n):  # atomic
    for i in range(n):
        t.右を向く()

def N回左を向く(t, n):  # atomic
    for i in range(n):
        t.左を向く()

turtles = [Turtle(3, 5), Turtle(4, 4), Turtle(1, 2)]

for i in range(len(turtles)):
    N回左を向く(turtles[i], i + 1)
for i in range(len(turtles)):
    N回前に進む(turtles[i], 2)

# リストから参照されなくなった亀は、盤面から消えることとする。
turtles[0] = Turtle(<0-3>, 3)
# リストから参照されなくなった亀は、盤面から消えることとする。
turtles[1] = Turtle(3, <0-2>)

for i in range(len(turtles)):
    N回右を向く(turtles[i], i)
for i in range(len(turtles)):
    N回前に進む(turtles[i], 3)`,
  },
  pythonGarbageCollection4: {
    title: 'ガベージコレクション(4)',
    program: `turtles = []
for i in range(5):
    turtles.append(Turtle(i + <0-2>, <5-7>))

for i in range(4):
    # del は、リストから要素を取り除く。
    # どこからも参照されなくなった亀は、盤面から消えることとする。
    del turtles[0]

    for t in turtles:
        t.後に戻る()`,
  },
  pythonGarbageCollection5: {
    title: 'ガベージコレクション(5)',
    program: `def 線を描く(x, y, turns, length):
    t = Turtle(x, y)
    for i in range(turns):
        t.左を向く()
    for i in range(length - 1):
        t.前に進む()
    # 線を描く() が終わると変数 t はなくなり、亀も消えることとする。

線を描く(<4-6>, 5, 2, 6)
線を描く(6, 2, 1, 6)
t = Turtle(<0-3>, 3)`,
  },
  pythonGarbageCollection6: {
    title: 'ガベージコレクション(6)',
    program: `def 線を描く(x, y, turns, length):
    t = Turtle(x, y)
    for i in range(turns):
        t.左を向く()
    for i in range(length - 1):
        t.前に進む()
    # 線を描く() が終わると変数 t はなくなり、亀も消えることとする。

def 四角を描く(x, y, size):
    線を描く(x, y, 0, size)
    線を描く(x, y + size, 1, size)
    線を描く(x - size, y + size, 2, size)
    線を描く(x - size, y, 3, size)

四角を描く(<5-7>, 0, 5)
四角を描く(4, <1-3>, 4)
t = Turtle(3, 3)`,
  },
  pythonChallengeII1TwoNames: {
    title: '二つの名前で交互に操る',
    program: `a = Turtle(<3-5>, 4)
b = a
c = Turtle(1, <4-6>)
b.後に戻る()
a.左を向く()
b.前に進む()
c.右を向く()
c.前に進む()
a.前に進む()
b.右を向く()
a.後に戻る()
c.後に戻る()`,
    generation: generation.arrays,
  },
  pythonChallengeII1ExchangeNames: {
    title: '一行で名前を取り替える',
    program: `first = Turtle(<1-3>, 4)
second = Turtle(5, <1-4>)
first.右を向く()
second.左を向く()
first, second = second, first
first.前に進む()
second.前に進む()
first.左を向く()
second.右を向く()
first.前に進む()
second.前に進む()
first.右を向く()
second.後に戻る()`,
    generation: generation.arrays,
  },
  pythonChallengeII1PickedFromList: {
    title: 'リストから選んだ亀',
    program: `a = Turtle(<1-3>, 3)
b = Turtle(5, <2-5>)
pair = [a, b]
selected = pair[0]
selected.右を向く()
pair[0].前に進む()
pair[1].後に戻る()
selected.左を向く()
pair[0].前に進む()
b.左を向く()
b.前に進む()
a.後に戻る()`,
    generation: generation.arrays,
  },
  pythonChallengeII1OverwrittenSlot: {
    title: '上書きされた要素のその後',
    program: `old = Turtle(<5-7>, 4)
new = Turtle(2, <1-4>)
slots = [old, new]
held = slots[1]
slots[1] = old
held.前に進む()
slots[1].左を向く()
slots[1].前に進む()
held.左を向く()
new.後に戻る()
old.左を向く()
slots[0].前に進む()`,
    generation: generation.arrays,
  },
  pythonChallengeII1SwitchActive: {
    title: '操る相手を途中で変える',
    program: `first = Turtle(<1-3>, 1)
second = Turtle(5, <4-6>)
active = second
active.後に戻る()
active.左を向く()
active = first
active.前に進む()
active.右を向く()
second.前に進む()
first.前に進む()
active.後に戻る()
second.右を向く()`,
    generation: generation.arrays,
  },
  pythonChallengeII1WaitForRoom: {
    title: '前の亀が空けるマス',
    program: `row = <1-5>
walker = Turtle(1, row)
walker.右を向く()
blocker = Turtle(2, row)
if walker.前に進めるか():
    walker.前に進む()
blocker.前に進む()
if walker.前に進めるか():
    walker.前に進む()
walker.前に進む()
walker.左を向く()
walker.前に進む()
blocker.左を向く()
blocker.前に進む()
walker.右を向く()`,
    generation: generation.arrays,
  },
  pythonChallengeII1SameTurtleTwice: {
    title: 'リストに二度入る亀',
    program: `shared = Turtle(<4-6>, 3)
separate = Turtle(1, <1-3>)
turns = [shared, separate, shared]
turns[0].左を向く()
turns[2].左を向く()
shared.前に進む()
turns[1].右を向く()
separate.前に進む()
turns[2].右を向く()
shared.前に進む()
separate.左を向く()
separate.前に進む()`,
    generation: generation.arrays,
  },
  pythonChallengeII1LendToFunction: {
    title: '関数に貸した二匹',
    program: `def draw(t):
    t.後に戻る()
    t.左を向く()
    t.前に進む()

a = Turtle(<3-5>, 4)
b = Turtle(2, <1-3>)
draw(b)
a.右を向く()
draw(a)
b.前に進む()
a.左を向く()
b.右を向く()
b.前に進む()`,
    generation: generation.arrays,
  },
  pythonChallengeII1RememberFirst: {
    title: '最初の亀を覚えておく',
    program: `current = Turtle(<4-6>, 2)
original = current
current.前に進む()
current = Turtle(1, <3-5>)
current.右を向く()
current.前に進む()
original.左を向く()
original.前に進む()
current.左を向く()
current.後に戻る()
original.右を向く()
original.前に進む()`,
    generation: generation.arrays,
  },
  pythonChallengeII1LocalRebind: {
    title: '関数の中だけの付け替え',
    program: `def shift(selected, other):
    selected.左を向く()
    selected = other
    selected.右を向く()
    selected.前に進む()

a = Turtle(<4-6>, 4)
b = Turtle(1, <1-3>)
shift(a, b)
a.前に進む()
b.後に戻る()
a.左を向く()
a.前に進む()
b.左を向く()
b.前に進む()`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
