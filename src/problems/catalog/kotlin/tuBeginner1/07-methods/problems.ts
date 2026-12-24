import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinMethod1: {
    title: '関数を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-5>)
    二歩前に進める(t)
    t.右を向く()
    三歩前に進める(t)
}

fun 二歩前に進める(t: Turtle) {
    t.前に進む()
    t.前に進む()
}

fun 三歩前に進める(t: Turtle) {
    t.前に進む()
    t.前に進む()
    t.前に進む()
}`,
  },
  kotlinMethod2: {
    title: '関数を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-7>, <0-5>)
    二歩前に進める(t)
    後ろを向く(t)
    t.前に進む()
}

fun 二歩前に進める(t: Turtle) {
    t.前に進む()
    t.前に進む()
}

fun 後ろを向く(t: Turtle) {
    t.右を向く()
    t.右を向く()
}`,
  },
  kotlinMethod3: {
    title: '関数を使おう(3)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-3>)
    N歩前に進める(t, <3-4>)
    t.右を向く()
    N歩前に進める(t, <1-3>)
}

fun N歩前に進める(t: Turtle, n: Int) {
    for (i in 0 until n) {
        t.前に進む()
    }
}`,
  },
  kotlinMethod4: {
    title: '関数を使おう(4)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-5>)
    二歩前に進める(t)
    t.右を向く()
    四歩前に進める(t)
}

fun 二歩前に進める(t: Turtle) {
    t.前に進む()
    t.前に進む()
}

fun 四歩前に進める(t: Turtle) {
    二歩前に進める(t)
    二歩前に進める(t)
}`,
  },
  kotlinMethod5: {
    title: '関数を使おう(5)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-6>)
    正方形を描く(t)
    t.後に戻る()
    t.後に戻る()
    正方形を描く(t)
}

fun 正方形を描く(t: Turtle) {
    for (i in 0 until 3) {
        t.前に進む()
        t.右を向く()
    }
}`,
  },
  kotlinReturn1: {
    title: 'return文を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-7>, <0-3>)
    val x = 二倍する(<1-3>)
    N歩前に進める(t, x)
}

fun N歩前に進める(t: Turtle, n: Int) {
    for (i in 0 until n) {
        t.前に進む()
    }
}

fun 二倍する(a: Int): Int {
    return a * 2
}`,
  },
  kotlinReturn2: {
    title: 'return文を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-3>)
    var x = 二倍する(2)
    N歩前に進める(t, x)
    t.右を向く()
    x = 二倍する(x - <2-4>)
    N歩前に進める(t, x)
}

fun N歩前に進める(t: Turtle, n: Int) {
    for (i in 0 until n) {
        t.前に進む()
    }
}

fun 二倍する(a: Int): Int {
    return a * 2
}`,
  },
  kotlinReturn3: {
    title: 'return文を使おう(3)',
    program: `fun main() {
    val t = Turtle(<0-7>, <0-2>)
    N歩前に進める(t, 加算する(1, <0-2>))
    N歩前に進める(t, 加算する(1, 2))
}

fun N歩前に進める(t: Turtle, n: Int) {
    for (i in 0 until n) {
        t.前に進む()
    }
}

fun 加算する(a: Int, b: Int) = a + b`,
  },
  kotlinReturn4: {
    title: 'return文を使おう(4)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-3>)
    for (i in 0 until <3-5>) {
        if (偶数か(i)) {
            t.右を向く()
            二歩前に進める(t)
        } else {
            二歩前に進める(t)
            t.右を向く()
            t.右を向く()
        }
    }
}

fun 二歩前に進める(t: Turtle) {
    t.前に進む()
    t.前に進む()
}

fun 偶数か(a: Int): Boolean {
    return a % 2 == 0
}`,
  },
  kotlinReturn5: {
    title: 'return文を使おう(5)',
    program: `fun main() {
    val t = Turtle(<0-3>, <2-5>)
    for (i in 0 until 3) {
        for (j in 0 until 3) {
            if (等しいか(i, j))
                t.右を向く()
            else
                二歩前に進める(t)
        }
        t.右を向く()
    }
}

fun 二歩前に進める(t: Turtle) {
    t.前に進む()
    t.前に進む()
}

fun 等しいか(a: Int, b: Int): Boolean {
    return a == b
}`,
  },
  kotlinChallengeI7ValueSnapshot: {
    title: '引数から計算した値',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-4>)
    val n = 1
    advance(t, n)
    for (i in 0 until n) {
        t.前に進む()
    }
    t.右を向く()
    t.前に進む()
}

fun advance(t: Turtle, n: Int) {
    val count = n + 1
    for (j in 0 until count) {
        t.前に進む()
    }
}`,
    generation: generation.methods,
  },
  kotlinChallengeI7ObjectMutation: {
    title: '関数に渡した亀',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-5>)
    corner(t)
    t.前に進む()
    corner(t)
    t.後に戻る()
}

fun corner(t: Turtle) {
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.後に戻る()
}`,
    generation: generation.methods,
  },
  kotlinChallengeI7ReturnedBudget: {
    title: '使い残しを返す関数',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-6>)
    val remaining = consume(t, <2-4>)
    t.右を向く()
    for (i in 0 until remaining) {
        t.前に進む()
    }
}

fun consume(t: Turtle, budget: Int): Int {
    t.前に進む()
    return budget - 1
}`,
    generation: generation.methods,
  },
  kotlinChallengeI7EarlyReturnGuard: {
    title: '何もせずに戻る関数',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    guarded(t, 0)
    t.右を向く()
    guarded(t, 1)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}

fun guarded(t: Turtle, enabled: Int) {
    if (enabled == 0) {
        return
    }
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.methods,
  },
  kotlinChallengeI7ArgumentOrder: {
    title: '引かれる数と引く数',
    program: `fun main() {
    val x = difference(<4-8>, 2)
    val y = difference(x, <1-3>)
    val t = Turtle(x, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.右を向く()
    t.前に進む()
}

fun difference(left: Int, right: Int): Int {
    val result = left - right
    return result
}`,
    generation: generation.methods,
  },
  kotlinChallengeI7NestedComposition: {
    title: '関数の中で回数を決める',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-4>)
    travel(t, <2-4>)
    t.右を向く()
    t.前に進む()
    t.左を向く()
    t.前に進む()
}

fun travel(t: Turtle, request: Int) {
    val count = reduce(request)
    for (i in 0 until count) {
        t.前に進む()
    }
}

fun reduce(n: Int) = n - 1`,
    generation: generation.methods,
  },
  kotlinChallengeI7ReturnSkipsSuffix: {
    title: '途中で切り上げる関数',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    visit(t, 1)
    t.右を向く()
    visit(t, 2)
    t.前に進む()
    t.左を向く()
}

fun visit(t: Turtle, n: Int) {
    t.前に進む()
    if (n == 1) {
        return
    }
    t.左を向く()
    t.前に進む()
    t.後に戻る()
}`,
    generation: generation.methods,
  },
  kotlinChallengeI7LocalShadow: {
    title: '外と中の同じ名前',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    val count = 1
    localWalk(t)
    t.右を向く()
    for (i in 0 until count) {
        t.前に進む()
    }
}

fun localWalk(t: Turtle) {
    val count = 2
    for (j in 0 until count) {
        t.前に進む()
    }
}`,
    generation: generation.methods,
  },
  kotlinChallengeI7PredicateAction: {
    title: '判定を返す関数',
    program: `fun main() {
    val t = Turtle(<1-5>, <0-5>)
    for (i in 1 until 4) {
        val turn = reaches(i, <1-4>)
        if (turn) {
            t.右を向く()
        } else {
            t.前に進む()
        }
    }
    t.後に戻る()
}

fun reaches(value: Int, target: Int): Boolean {
    return value == target
}`,
    generation: generation.methods,
  },
  kotlinChallengeI7CarriedReturn: {
    title: '戻り値をもう一度渡す',
    program: `fun main() {
    val t = Turtle(<1-7>, <0-4>)
    var count = next(1)
    count = next(count)
    for (i in 0 until count) {
        t.前に進む()
    }
    t.左を向く()
    t.前に進む()
}

fun next(n: Int): Int {
    val result = n + 1
    return result
}`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
