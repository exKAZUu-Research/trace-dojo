import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinWhile1: {
    title: 'while文を使おう(1)',
    program: `fun main() {
    val 亀 = Turtle()
    var i = 0
    while (i < <2-7>) {
        亀.前に進む()
        i++
    }
}`,
  },
  kotlinWhile2: {
    title: 'while文を使おう(2)',
    program: `fun main() {
    val 亀 = Turtle(<0-3>, <0-3>)
    var i = <1-3>
    while (i < <4-6>) {
        亀.前に進む()
        i++
    }
}`,
  },
  kotlinWhile3: {
    title: 'while文を使おう(3)',
    program: `fun main() {
    val 亀 = Turtle()
    var i = 0
    while (i < <1-5>) {
        i++
        亀.前に進む()
        亀.右を向く()
    }
}`,
  },
  kotlinWhile4: {
    title: 'while文を使おう(4)',
    program: `fun main() {
    val 亀 = Turtle(<0-3>, <0-3>)
    亀.右を向く()
    var i = <1-3>
    while (i < <4-6>) {
        亀.前に進む()
        亀.前に進む()
        亀.左を向く()
        i++
    }
}`,
  },
  kotlinWhile5: {
    title: 'while文を使おう(5)',
    program: `fun main() {
    val 亀 = Turtle()
    var i = <1-3>
    while (i < <3-6>) {
        亀.前に進む()
        亀.右を向く()
        亀.前に進む()
        亀.左を向く()
        i++
    }
}`,
  },
  kotlinFor1: {
    title: 'for文を使おう(1)',
    program: `fun main() {
    val 亀 = Turtle()
    for (i in 0 until <2-7>) {
        亀.前に進む()
    }
}`,
  },
  kotlinFor2: {
    title: 'for文を使おう(2)',
    program: `fun main() {
    val 亀 = Turtle(<0-3>, <0-3>)
    for (i in <1-3> until <4-6>) {
        亀.前に進む()
    }
}`,
  },
  kotlinFor4: {
    title: 'for文を使おう(3)',
    program: `fun main() {
    val 亀 = Turtle(<1-5>, <1-5>)
    for (i in 1 until <2-6>) {
        亀.前に進む()
        亀.右を向く()
    }
    亀.後に戻る()
}`,
  },
  kotlinFor5: {
    title: 'for文を使おう(4)',
    program: `fun main() {
    var x = 0
    for (i in <1-3>..<4-6>) {
        x += i
    }
    x /= 3
    val 亀 = Turtle(x + 1, <0-6>)
    亀.前に進む()
}`,
  },
  kotlinFor6: {
    title: 'for文を使おう(5)',
    program: `fun main() {
    var a = 0
    var b = 100
    for (i in <2-8> downTo 1) {
        a += i
        b -= i
    }
    a /= 4
    b /= 5
    val 亀 = Turtle(a % 6, b % 6)
    亀.前に進む()
}`,
  },
  kotlinFor7: {
    title: 'for文を使おう(6)',
    program: `fun main() {
    val 亀 = Turtle(<2-5>, <0-4>)
    var sum = 0
    for (i in 1..<4-6>) {
        sum += i
        亀.前に進む()
        亀.左を向く()
    }
    for (i in sum / 4 downTo 0) {
        亀.前に進む()
        亀.前に進む()
        亀.右を向く()
    }
}`,
  },
  kotlinChallengeI3CountdownRetreat: {
    title: 'downToで数える回数',
    program: `fun main() {
    val t = Turtle(<1-5>, <0-4>)
    t.前に進む()
    t.前に進む()
    t.前に進む()
    for (i in <2-4> downTo 1) {
        t.後に戻る()
    }
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3StrideCounter: {
    title: '飛び飛びに数える step',
    program: `fun main() {
    val t = Turtle(<1-5>, <1-5>)
    for (i in 0 until <4-8> step 2) {
        t.前に進む()
        t.右を向く()
    }
    t.後に戻る()
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3ConsumedBudget: {
    title: '使うと減る残り',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-4>)
    var budget = <3-7>
    while (budget > 0) {
        t.前に進む()
        budget -= 2
    }
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3AccumulatedOrigin: {
    title: 'ループで求めた座標',
    program: `fun main() {
    var sum = 0
    for (i in <1-3> until <3-5>) {
        sum += i
    }
    val y = sum - 2
    val t = Turtle(sum, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3MultiplicativeStop: {
    title: '掛けて増やすカウンター',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-4>)
    var n = <1-3>
    while (n < 8) {
        t.前に進む()
        n *= 2
    }
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3ChainedLoops: {
    title: '続けて使うカウンター',
    program: `fun main() {
    val t = Turtle(<1-3>, <1-3>)
    var n = <2-5>
    while (n > 1) {
        t.前に進む()
        n--
    }
    t.右を向く()
    while (n < <2-5>) {
        t.前に進む()
        n++
    }
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `fun main() {
    val t = Turtle(<1-4>, <0-4>)
    var i = 0
    var limit = <3-7>
    while (i < limit) {
        t.前に進む()
        i++
        limit--
    }
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3PreupdatedBudget: {
    title: '先に減らすカウンター',
    program: `fun main() {
    val t = Turtle(<2-4>, <2-4>)
    var remaining = <1-5>
    while (remaining > 0) {
        remaining--
        t.後に戻る()
        t.左を向く()
    }
    t.前に進む()
    t.右を向く()
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3RemainderOrigin: {
    title: '合計の商と余り',
    program: `fun main() {
    var sum = <0-3>
    for (i in 1..<2-4>) {
        sum += i * 2
    }
    val x = sum % 3
    val y = sum / 3
    val t = Turtle(x, y)
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.loops,
  },
  kotlinChallengeI3ZeroPassSection: {
    title: '空の範囲',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-5>)
    t.前に進む()
    for (i in <3-5> until <1-3>) {
        t.後に戻る()
    }
    t.右を向く()
    for (j in 0 until <1-3>) {
        t.前に進む()
    }
    t.左を向く()
}`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
