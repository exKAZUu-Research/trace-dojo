import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinMultiObject1: {
    title: '複数のオブジェクトを使おう(1)',
    program: `fun main() {
    val t1 = Turtle(<0-3>, 1)
    val t2 = Turtle(<3-6>, 3)
    t1.前に進む()
    t1.右を向く()
    t2.前に進む()
    t2.左を向く()
}`,
  },
  kotlinMultiObject2: {
    title: '複数のオブジェクトを使おう(2)',
    program: `fun main() {
    val t1 = Turtle(<0-3>, 1)
    t1.前に進む()
    t1.右を向く()
    val t2 = Turtle(<1-5>, 3)
    t2.前に進む()
    t2.左を向く()
    t2.前に進む()
}`,
  },
  kotlinMultiObject3: {
    title: '複数のオブジェクトを使おう(3)',
    program: `fun main() {
    val t1 = Turtle(<0-3>, 4)
    val t2 = Turtle(<4-7>, 4)
    val t3 = Turtle(2, <0-3>)

    t1.右を向く()
    t1.右を向く()
    t1.前に進む()

    t2.左を向く()
    t2.左を向く()
    t2.前に進む()

    t3.右を向く()
    t3.前に進む()
    t3.前に進む()
}`,
  },
  kotlinMultiObject4: {
    title: '複数のオブジェクトを使おう(4)',
    program: `fun main() {
    val t1 = Turtle(<0-2>, 6)
    val t2 = Turtle(6, <0-4>)

    t1.右を向く()
    t1.右を向く()

    for (i in 0 until 5) {
        t1.前に進む()
        t2.前に進む()
        if (i % 2 == 0) {
            t1.左を向く()
            t2.左を向く()
        } else {
            t1.右を向く()
            t2.右を向く()
        }
    }
}`,
  },
  kotlinMultiObject5: {
    title: '複数のオブジェクトを使おう(5)',
    program: `fun main() {
    val turtles = arrayOf(Turtle(0, 3), Turtle(<3-7>, 3), Turtle(0, 0), Turtle(1, 6), Turtle(6, 4))
    val t1 = turtles[0]

    t1.右を向く()

    while (t1.前に進めるか()) {
        while (t1.前に進めるか()) {
            t1.前に進む()
        }
        t1.右を向く()
    }
}`,
  },
  kotlinMultiObject6: {
    title: '複数のオブジェクトを使おう(6)',
    program: `fun main() {
    val turtles = mutableListOf<Turtle>()
    for (i in 0 until 3) {
        turtles.add(Turtle(<0-3> + i * 2, 0))
    }

    for (i in 0 until <2-4>) {
        for (j in turtles.indices) {
            N歩前に進める(turtles[j], j)
        }
    }
}

fun N歩前に進める(t: Turtle, n: Int) { // atomic
    for (i in 0 until n) {
        t.前に進む()
    }
}`,
  },
  kotlinGarbageCollection1: {
    title: 'ガベージコレクション(1)',
    program: `fun main() {
    val t1 = Turtle(<0-4>, 1)
    t1.前に進む()
    t1.右を向く()
    var t2 = Turtle(<2-6>, 3)
    t2.前に進む()
    // ガベージコレクションで亀が消えることとする。
    t2 = t1
    t2.前に進む()
}`,
  },
  kotlinGarbageCollection2: {
    title: 'ガベージコレクション(2)',
    program: `fun main() {
    val t1 = Turtle(<0-3>, 1)
    var t2 = Turtle(<3-6>, 3)
    var t3 = Turtle(5, 5)

    t1.前に進む()
    t2.前に進む()
    t3.前に進む()

    // ガベージコレクションで亀が消えることとする。
    t2 = t1
    // ガベージコレクションで亀が消えることとする。
    t3 = t2

    t3.前に進む()
    t2.前に進む()
    t1.前に進む()
}`,
  },
  kotlinGarbageCollection3: {
    title: 'ガベージコレクション(3)',
    program: `fun main() {
    val turtles = arrayOf(Turtle(<0-3>, 3), Turtle(3, 4))

    for (i in turtles.indices)
        N回右を向く(turtles[i], i)
    for (i in turtles.indices)
        N回前に進む(turtles[i], 3)

    // ガベージコレクションで亀が消えることとする。
    turtles[0] = Turtle(<4-6>, 3)
    // ガベージコレクションで亀が消えることとする。
    turtles[1] = Turtle(3, <0-3>)

    for (i in turtles.indices)
        N回左を向く(turtles[i], i)
    for (i in turtles.indices)
        N回前に進む(turtles[i], 3)
}

fun N回前に進む(t: Turtle, n: Int) { // atomic
    for (i in 0 until n) t.前に進む()
}

fun N回右を向く(t: Turtle, n: Int) { // atomic
    for (i in 0 until n) t.右を向く()
}

fun N回左を向く(t: Turtle, n: Int) { // atomic
    for (i in 0 until n) t.左を向く()
}`,
  },
  kotlinGarbageCollection4: {
    title: 'ガベージコレクション(4)',
    program: `fun main() {
    val turtles = arrayOfNulls<Turtle>(5)
    for (i in turtles.indices) {
        turtles[i] = Turtle(i + <0-3>, <0-3>)
    }

    for (i in 0 until turtles.size - 1) {
        // nullは、何も参照していないことを示す特別な値。
        // ガベージコレクションで亀が消えることとする。
        turtles[i] = null

        for (t in turtles) {
            t?.前に進む()
        }
    }
}`,
  },
  kotlinGarbageCollection5: {
    title: 'ガベージコレクション(5)',
    program: `fun main() {
    線を描く(<0-3>, 1, 1, 5)
    線を描く(<1-5>, 5, 2, 5)
    val t = Turtle(3, <2-5>)
    t.右を向く()
}

fun 線を描く(x: Int, y: Int, dir: Int, len: Int) {
    val t = Turtle(x, y)
    for (i in 0 until dir) {
        t.右を向く()
    }
    for (i in 0 until len - 1) {
        t.前に進む()
    }
    // 線を描く()関数が終わると変数tはなくなり、亀も消えることとする。
}`,
  },
  kotlinGarbageCollection6: {
    title: 'ガベージコレクション(6)',
    program: `fun main() {
    正方形を描く(0, 0, <5-7>)
    正方形を描く(<2-4>, 3, 3)
    val t = Turtle(<2-5>, 3)
    t.右を向く()
}

fun 正方形を描く(x: Int, y: Int, size: Int) {
    線を描く(x, y, 0, size)
    線を描く(x, y + size, 1, size)
    線を描く(x + size, y + size, 2, size)
    線を描く(x + size, y, 3, size)
}

fun 線を描く(x: Int, y: Int, dir: Int, len: Int) {
    val t = Turtle(x, y)
    for (i in 0 until dir) {
        t.右を向く()
    }
    for (i in 0 until len - 1) {
        t.前に進む()
    }
    // 線を描く()関数が終わると変数tはなくなり、亀も消えることとする。
}`,
  },
  kotlinChallengeII1SharedHeading: {
    title: '同じ亀を指す二つの名前',
    program: `fun main() {
    val first = Turtle(2, <2-5>)
    val alias = first
    val other = Turtle(<4-7>, 2)
    first.前に進む()
    alias.右を向く()
    first.前に進む()
    other.左を向く()
    other.前に進む()
    alias.後に戻る()
    first.左を向く()
    alias.前に進む()
    other.後に戻る()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1SwapHandles: {
    title: '一時変数で名前を交換する',
    program: `fun main() {
    var left = Turtle(<1-3>, 2)
    var right = Turtle(<4-6>, <1-4>)
    left.右を向く()
    right.左を向く()
    val saved = left
    left = right
    right = saved
    left.前に進む()
    right.後に戻る()
    left.右を向く()
    right.左を向く()
    left.前に進む()
    right.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1RowAlias: {
    title: '配列の中の亀と別名',
    program: `fun main() {
    val a = Turtle(<1-3>, <1-5>)
    val b = Turtle(<5-7>, 2)
    val pair = arrayOf(a, b)
    val selected = pair[1]
    selected.左を向く()
    pair[1].前に進む()
    pair[0].前に進む()
    selected.右を向く()
    pair[1].前に進む()
    a.右を向く()
    a.前に進む()
    b.後に戻る()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1ReplaceSlot: {
    title: '入れ替えた要素と残った別名',
    program: `fun main() {
    val old = Turtle(2, <3-6>)
    val replacement = Turtle(<4-7>, 2)
    val slots = arrayOf(old, replacement)
    val held = slots[0]
    slots[0] = replacement
    held.前に進む()
    slots[0].左を向く()
    slots[0].前に進む()
    held.右を向く()
    old.前に進む()
    replacement.右を向く()
    slots[1].前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1DetachAlias: {
    title: '別名の付け替え',
    program: `fun main() {
    val first = Turtle(<1-3>, <2-5>)
    val second = Turtle(<4-7>, 2)
    var active = first
    active.前に進む()
    active.右を向く()
    active = second
    active.左を向く()
    active.前に進む()
    first.後に戻る()
    second.右を向く()
    active.前に進む()
    first.左を向く()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1BlockedLane: {
    title: '他の亀がふさぐマス',
    program: `fun main() {
    val x = <1-6>
    val walker = Turtle(x, 2)
    val blocker = Turtle(x, 3)
    if (walker.前に進めるか()) {
        walker.前に進む()
    }
    blocker.右を向く()
    blocker.前に進む()
    if (walker.前に進めるか()) {
        walker.前に進む()
    }
    walker.左を向く()
    walker.前に進む()
    blocker.左を向く()
    blocker.前に進む()
    walker.右を向く()
    walker.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1RepeatedEntry: {
    title: '同じ亀が二つの要素にある',
    program: `fun main() {
    val shared = Turtle(<0-3>, 2)
    val separate = Turtle(<4-7>, 2)
    val turns = arrayOf(shared, shared, separate)
    turns[0].右を向く()
    turns[1].右を向く()
    shared.前に進む()
    turns[2].左を向く()
    separate.前に進む()
    turns[0].左を向く()
    shared.前に進む()
    separate.右を向く()
    separate.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1PassReference: {
    title: '関数へ渡した亀',
    program: `fun main() {
    val a = Turtle(<0-3>, <2-5>)
    val b = Turtle(<5-7>, 2)
    draw(a)
    b.左を向く()
    draw(b)
    a.後に戻る()
    b.右を向く()
    a.左を向く()
    a.前に進む()
}

fun draw(t: Turtle) {
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1KeepOriginal: {
    title: '元の参照を残して新しい亀へ',
    program: `fun main() {
    var current = Turtle(<0-3>, <1-3>)
    val original = current
    current.前に進む()
    current = Turtle(<5-7>, 2)
    current.左を向く()
    current.前に進む()
    original.右を向く()
    original.前に進む()
    current.右を向く()
    current.前に進む()
    original.左を向く()
    original.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeII1ParameterRebind: {
    title: '関数の中だけの付け替え',
    program: `fun main() {
    val a = Turtle(<0-3>, <1-5>)
    val b = Turtle(<5-7>, 2)
    shift(a, b)
    a.前に進む()
    b.後に戻る()
    a.右を向く()
    a.前に進む()
    b.左を向く()
    b.前に進む()
}

fun shift(selected: Turtle, other: Turtle) {
    var t = selected
    t.右を向く()
    t = other
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
