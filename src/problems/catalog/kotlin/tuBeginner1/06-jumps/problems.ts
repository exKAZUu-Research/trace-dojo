import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinBreak1: {
    title: 'break文を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-7>, <0-6>)
    while (true) {
        if (!t.前に進めるか()) break
        t.前に進む()
    }
}`,
  },
  kotlinBreak2: {
    title: 'break文を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-5>)
    while (true) {
        if (!t.前に進めるか()) break
        t.前に進む()
        t.右を向く()

        if (!t.前に進めるか()) break
        t.前に進む()
        t.左を向く()
    }
}`,
  },
  kotlinBreak3: {
    title: 'break文を使おう(3)',
    program: `fun main() {
    val t = Turtle(<1-6>, <1-6>)
    for (i in 0 until 4) {
        while (true) {
            t.前に進む()
            if (!t.前に進めるか()) break
        }
        t.右を向く()
    }
}`,
  },
  kotlinBreak5: {
    title: 'break文を使おう(4)',
    program: `fun main() {
    val t = Turtle(<1-7>, <0-6>)
    for (i in 0 until 3) {
        for (j in 0 until 6) {
            if (!t.前に進めるか()) break
            t.前に進む()
            if (j % 3 == 0) {
                t.左を向く()
            } else {
                t.右を向く()
            }
        }
        t.右を向く()
    }
}`,
  },
  kotlinContinue1: {
    title: 'continue文を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-7>, <0-4>)
    for (i in 0 until <3-5>) {
        if (i == 0) {
            continue
        }
        t.前に進む()
    }
}`,
  },
  kotlinContinue2: {
    title: 'continue文を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-5>, <1-6>)
    for (i in 0 until <5-7>) {
        if (i % <2-4> == 1) {
            t.右を向く()
            continue
        }
        t.前に進む()
    }
}`,
  },
  kotlinContinue3: {
    title: 'continue文を使おう(3)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-4>)
    for (i in 0 until 2) {
        for (j in i * 4 until 8) {
            if (j % 4 == 1) {
                t.右を向く(); continue
            } else if (j % 4 == 3) {
                t.左を向く(); continue
            }
            t.前に進む()
        }
        t.左を向く()
    }
}`,
  },
  kotlinContinue4: {
    title: 'continue文を使おう(4)',
    program: `fun main() {
    val t = Turtle(<0-7>, <0-7>)
    for (i in 0 until 3) {
        for (j in i until 6) {
            if (j % 2 == 0) {
                t.右を向く(); continue
            }
            if (t.前に進めるか()) {
                t.前に進む()
            }
        }
        t.左を向く()
    }
}`,
  },
  kotlinContinue5: {
    title: 'continue文を使おう(5)',
    program: `fun main() {
    val t = Turtle(<0-7>, <0-7>)
    for (i in 0 until 3) {
        for (j in i + 1 until 6) {
            if (j % 4 == 0) {
                t.左を向く(); continue
            } else if (j % 3 == 2) {
                t.右を向く(); continue
            }
            if (t.前に進めるか()) {
                t.前に進む()
            }
        }
    }
}`,
  },
  kotlinChallengeI6ThresholdBreak: {
    title: '条件を満たした回で抜ける合計',
    program: `fun main() {
    var sum = 0
    for (i in 1 until 5) {
        sum += i
        if (sum >= 3) {
            break
        }
    }
    val t = Turtle(sum, <0-6>)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6BreakBeforeAction: {
    title: '動く前の break',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    for (i in 0 until 4) {
        if (i == 2) {
            break
        }
        t.前に進む()
    }
    t.右を向く()
    t.前に進む()
    t.左を向く()
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6BreakAfterAction: {
    title: '動いた後の break',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    for (i in 0 until 4) {
        t.前に進む()
        if (i == 1) {
            break
        }
    }
    t.後に戻る()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6InnerBreak: {
    title: '内側のループだけを抜ける break',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-6>)
    for (i in 0 until 2) {
        for (j in 0 until 3) {
            t.前に進む()
            if (j == i) {
                break
            }
        }
        t.右を向く()
    }
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6SkippedSum: {
    title: '足さない回がある合計',
    program: `fun main() {
    var sum = 0
    for (i in 1 until 4) {
        if (i == 2) {
            continue
        }
        sum += i
    }
    val t = Turtle(sum, <0-6>)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6ProgressBeforeContinue: {
    title: '減らしてから continue',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    var remaining = 3
    while (remaining > 0) {
        remaining--
        if (remaining == 1) {
            continue
        }
        t.前に進む()
    }
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6SkipThenStop: {
    title: 'continue と break を一つのループに',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    for (i in 0 until 5) {
        if (i == 1) {
            continue
        }
        if (i == 3) {
            break
        }
        t.前に進む()
    }
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6GuardedExit: {
    title: '進めるかを確かめて抜けるループ',
    program: `fun main() {
    val t = Turtle(<0-6>, <3-6>)
    for (i in 0 until 4) {
        if (!t.前に進めるか()) {
            t.右を向く()
            break
        }
        t.前に進む()
    }
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6InnerContinue: {
    title: '内側のループで飛ばす回',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-6>)
    for (i in 0 until 2) {
        for (j in 0 until 2) {
            if (j == i) {
                continue
            }
            t.前に進む()
        }
        t.右を向く()
    }
}`,
    generation: generation.jumps,
  },
  kotlinChallengeI6SwitchAndLoopExit: {
    title: 'when の中の break',
    program: `fun main() {
    val t = Turtle(<1-7>, <0-6>)
    for (i in 0 until 4) {
        when (i) {
            0 -> t.右を向く()
            3 -> break
            else -> t.前に進む()
        }
        t.左を向く()
    }
}`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
