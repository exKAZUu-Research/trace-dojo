import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinDoubleLoop1: {
    title: '二重ループ(1)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-3>)
    for (i in 0 until <2-4>) {
        for (j in 0 until <2-4>) {
            t.前に進む()
        }
        t.右を向く()
    }
}`,
  },
  kotlinDoubleLoop3: {
    title: '二重ループ(2)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-3>)
    for (i in <3-5> downTo 1) {
        for (j in 0 until i) {
            t.前に進む()
        }
        t.右を向く()
    }
}`,
  },
  kotlinDoubleLoop4: {
    title: '二重ループ(3)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-3>)
    for (i in <2-4> downTo 1) {
        var j = i
        while (j >= 0) {
            t.前に進む()
            j--
        }
        t.右を向く()
    }
}`,
  },
  kotlinDoubleLoop5: {
    title: '二重ループ(4)',
    program: `fun main() {
    val t = Turtle(<0-4>, 0)
    for (i in 0 until <2-4>) {
        for (j in 0..i) {
            t.前に進む()
        }
        t.右を向く()
        for (k in 0 until i) {
            t.前に進む()
        }
        t.左を向く()
    }
}`,
  },
  kotlinIf1: {
    title: 'if文を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-4>)
    for (i in 0 until <7-10>) {
        t.前に進む()
        if (i % 3 == 2) {
            t.右を向く()
        }
    }
}`,
  },
  kotlinIf3: {
    title: 'if文を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-4>)
    for (i in 0 until <3-6>) {
        t.前に進む()
        if (i % 2 == 0) {
            t.右を向く()
        } else {
            t.左を向く()
        }
    }
}`,
  },
  kotlinIf5: {
    title: 'if文を使おう(3)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-4>)
    for (i in 0 until <2-4>) {
        for (j in 0 until 2) {
            if (j % 2 == 0) {
                t.前に進む()
            } else {
                t.右を向く()
            }
        }
        t.前に進む()
        t.左を向く()
    }
}`,
  },
  kotlinChallengeI4InnerCountdown: {
    title: '内側で数え下ろす',
    program: `fun main() {
    val t = Turtle(<2-7>, <3-7>)
    for (i in 0 until 2) {
        for (j in <1-3> downTo 1) {
            t.後に戻る()
        }
        t.右を向く()
    }
    t.前に進む()
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4EmptyInnerPass: {
    title: '一度も回らない内側ループ',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-6>)
    for (i in 0 until 2) {
        for (j in 0 until i) {
            t.前に進む()
        }
        t.右を向く()
    }
    t.後に戻る()
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4GridAccumulator: {
    title: '二重ループで足し込む',
    program: `fun main() {
    var sum = <0-3>
    for (i in 0 until 2) {
        for (j in 0 until 2) {
            sum += i + j
        }
    }
    val t = Turtle(sum, <0-6>)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4InnerAlternation: {
    title: '内側の番号で分ける',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-6>)
    for (i in 0 until 2) {
        for (j in 0 until 2) {
            if (j == 0) {
                t.前に進む()
            } else {
                t.後に戻る()
            }
        }
        t.右を向く()
    }
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4DependentStart: {
    title: '外側の番号から始まる内側ループ',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-4>)
    for (i in 0 until 2) {
        for (j in i until 2) {
            t.前に進む()
        }
        t.右を向く()
    }
    t.後に戻る()
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4UpdatedCondition: {
    title: '更新してから判定',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-7>)
    var n = 0
    for (i in 0 until 3) {
        n++
        if (n < 2) {
            t.右を向く()
        } else {
            t.前に進む()
        }
    }
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4IndependentConditions: {
    title: '続けて調べる二つのif',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-7>)
    var state = 0
    for (i in 0 until 2) {
        if (state == 0) {
            state = 1
            t.右を向く()
        }
        if (state == 1) {
            t.前に進む()
        }
    }
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4NestedConditions: {
    title: 'if文の中のif文',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-6>)
    for (i in 0 until 3) {
        if (i > 0) {
            if (i == 1) {
                t.右を向く()
            } else {
                t.前に進む()
            }
        }
        t.前に進む()
    }
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4BranchAssignment: {
    title: '分岐で変わる値',
    program: `fun main() {
    var x = <0-4>
    for (i in 0 until 2) {
        if (i == 0) {
            x += 2
        } else {
            x--
        }
    }
    val t = Turtle(x, <0-6>)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.branches,
  },
  kotlinChallengeI4LaggedState: {
    title: '前の回の番号で判定',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-6>)
    var previous = 0
    for (i in 1 until 4) {
        if (previous == 1) {
            t.右を向く()
        } else {
            t.前に進む()
        }
        previous = i
    }
}`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
