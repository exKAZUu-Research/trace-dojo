import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinElseIf1: {
    title: 'else if文を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-5>)
    for (i in 0 until <4-7>) {
        if (i < 2) {
            t.前に進む()
        } else if (i == 2) {
            t.左を向く()
        } else {
            t.後に戻る()
        }
    }
}`,
  },
  kotlinElseIf2: {
    title: 'else if文を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-5>)
    for (i in 0 until <5-8>) {
        if (i % 4 == 0) {
            t.前に進む()
        } else if (i % 4 == 1) {
            t.右を向く()
        } else if (i % 4 == 2) {
            t.前に進む()
        } else {
            t.左を向く()
        }
    }
}`,
  },
  kotlinElseIf3: {
    title: 'else if文を使おう(3)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-5>)
    for (i in 0 until 7) {
        if (i < 2) {
            t.前に進む()
        } else if (i == 2) {
            t.左を向く()
        } else if (i == <4-7>) {
            t.右を向く()
        } else {
            t.後に戻る()
        }
    }
}`,
  },
  kotlinElseIf5: {
    title: 'else if文を使おう(4)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-4>)
    for (i in 0 until <6-9>) {
        if (i % 5 == 1) {
            t.右を向く()
        } else if (i % 5 == 3) {
            t.左を向く()
        } else {
            t.前に進む()
        }
    }
}`,
  },
  kotlinSwitch1: {
    title: 'when式を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-5>)
    for (i in 0 until <4-7>) {
        when (i) {
            0, 1 -> t.前に進む()
            2 -> t.左を向く()
            else -> t.後に戻る()
        }
    }
}`,
  },
  kotlinSwitch2: {
    title: 'when式を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-5>)
    for (i in 0 until <5-8>) {
        when (i % 4) {
            1 -> t.右を向く()
            3 -> t.左を向く()
            else -> t.前に進む()
        }
    }
}`,
  },
  kotlinSwitch3: {
    title: 'when式を使おう(3)',
    program: `fun main() {
    val t = Turtle(<1-6>, <0-5>)
    for (i in 0 until <6-9>) {
        when (i) {
            0, 1 -> t.前に進む()
            2 -> t.左を向く()
            in 4..5 -> t.右を向く()
            else -> t.後に戻る()
        }
    }
}`,
  },
  kotlinSwitch5: {
    title: 'when式を使おう(4)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-5>)
    for (i in 0 until <8-11>) {
        when (i % 6) {
            0 -> t.左を向く()
            1, 2 -> t.後に戻る()
            3 -> t.右を向く()
            else -> t.前に進む()
        }
    }
}`,
  },
  kotlinChallengeI5OverlappingRanges: {
    title: '重なる条件',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    for (n in 1 until 4) {
        if (n < 3) {
            t.前に進む()
        } else if (n < 4) {
            t.右を向く()
        } else {
            t.後に戻る()
        }
    }
    t.前に進む()
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5DescendingCategories: {
    title: '減っていく値の三分岐',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    for (n in 3 downTo 1) {
        if (n > 2) {
            t.前に進む()
            t.右を向く()
        } else if (n == 2) {
            t.前に進む()
        } else {
            t.左を向く()
            t.前に進む()
        }
    }
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5ComputedSelector: {
    title: '計算した値で選ぶ',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-7>)
    var total = 0
    for (i in 1 until 4) {
        total += i
        when (total % 3) {
            0 -> t.前に進む()
            else -> t.右を向く()
        }
    }
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5GroupedState: {
    title: '値を返す分岐',
    program: `fun main() {
    var x = <0-3>
    for (n in 1 until 4) {
        x += when (n) {
            1, 3 -> 1
            else -> 2
        }
    }
    val t = Turtle(x, <0-6>)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5DefaultTransition: {
    title: 'どれにも当たらないときの次の状態',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-7>)
    var state = 4
    for (i in 0 until 2) {
        when (state) {
            1 -> t.前に進む()
            else -> {
                state = 1
                t.右を向く()
            }
        }
    }
    t.前に進む()
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5CaseSequence: {
    title: '一つの分岐に二つの命令',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    for (n in 0 until 2) {
        when (n) {
            0 -> {
                t.前に進む()
                t.左を向く()
            }
            else -> {
                t.後に戻る()
                t.右を向く()
            }
        }
    }
    t.前に進む()
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5SwitchThenCondition: {
    title: '分岐で決めた値を調べる',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-7>)
    for (i in 0 until 2) {
        val state = when (i) {
            0 -> 1
            else -> 2
        }
        if (state == 1) {
            t.右を向く()
        }
        t.前に進む()
    }
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5AssignmentPriority: {
    title: '先に成り立つ条件',
    program: `fun main() {
    var x = <0-4>
    val n = 2
    if (n <= 2) {
        x += n
    } else if (n == 2) {
        x = 1
    } else {
        x = 4
    }
    val y = x - 1
    val t = Turtle(x, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.後に戻る()
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5NestedSelection: {
    title: '分岐の中でもう一度調べる',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-6>)
    for (i in 0 until 3) {
        when (i % 2) {
            0 -> {
                if (i == 0) {
                    t.右を向く()
                } else {
                    t.左を向く()
                }
            }
            else -> t.前に進む()
        }
        t.前に進む()
    }
}`,
    generation: generation.selection,
  },
  kotlinChallengeI5StateCycle: {
    title: '巡る状態',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-6>)
    var state = 0
    for (i in 0 until 3) {
        when (state) {
            0 -> {
                t.前に進む()
                state = 2
            }
            2 -> {
                t.右を向く()
                state = 1
            }
            else -> {
                t.前に進む()
                state = 0
            }
        }
    }
}`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
