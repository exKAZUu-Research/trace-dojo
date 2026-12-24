import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinException1: {
    title: '例外(1)',
    program: `fun main() {
    val m = MyTurtle()
    try {
        m.drawLine()
        m.drawLine()
    } catch (e: Exception) {
        m.t.右を向く()
        m.t.前に進む()
    }
}

class MyTurtle {
    val t = Turtle(<0-6>, <0-3>)

    fun drawLine() {
        for (i in 0 until 4) {
            if (!t.前に進めるか()) {
                throw RuntimeException("cannot move")
            }
            this.t.前に進む()
        }
    }
}`,
  },
  kotlinException2: {
    title: '例外(2)',
    program: `fun main() {
    val m = MyTurtle()
    try {
        m.drawLine()
        m.drawLine()
    } catch (e: ArithmeticException) {
        m.t.右を向く()
        m.t.前に進む()
    }
}

class MyTurtle {
    val t = Turtle(<0-7>, <0-3>)

    fun drawLine() {
        for (i in 0 until 4) {
            if (!t.前に進めるか()) {
                throw RuntimeException("cannot move")
            }
            this.t.前に進む()
        }
    }
}`,
  },
  kotlinException3: {
    title: '例外(3)',
    program: `fun main() {
    val m = MyTurtle()
    val 曲がった = try {
        m.drawLine()
        m.drawLine()
        false
    } catch (e: Exception) {
        m.t.右を向く()
        m.t.前に進む()
        true
    }
    if (曲がった) {
        m.t.左を向く()
    }
}

class MyTurtle {
    val t = Turtle(<0-6>, <0-3>)

    fun drawLine() {
        for (i in 0 until 4) {
            if (!t.前に進めるか()) {
                throw RuntimeException("cannot move")
            }
            this.t.前に進む()
        }
    }
}`,
  },
  kotlinException4: {
    title: '例外(4)',
    program: `fun main() {
    val m = MyTurtle()
    try {
        m.drawLine()
        m.drawLine()
    } catch (e: Exception) {
        m.t.前に進む()
        m.t.右を向く()
    }
}

class MyTurtle {
    val t = Turtle(<0-6>, <0-3>)

    fun drawLine() {
        try {
            for (i in 0 until 4) {
                if (!t.前に進めるか()) {
                    throw RuntimeException("cannot move")
                }
                this.t.前に進む()
            }
        } catch (e: RuntimeException) {
            t.右を向く()
            throw e // catchした例外をもう一度throwする。
        }
    }
}`,
  },
  kotlinException5: {
    title: '例外(5)',
    program: `fun main() {
    val m = MyTurtle()
    try {
        m.drawLine()
        m.drawLine()
    } catch (e: RuntimeException) {
        m.t.前に進む()
        throw e // catchした例外をもう一度throwする。
    }
}

class MyTurtle {
    val t = Turtle(<0-6>, <0-3>)

    fun drawLine() {
        try {
            for (i in 0 until 4) {
                if (!t.前に進めるか()) {
                    throw RuntimeException("cannot move")
                }
                this.t.前に進む()
            }
        } catch (e: RuntimeException) {
            t.右を向く()
            throw e // catchした例外をもう一度throwする。
        }
    }
}`,
  },
  kotlinOriginalException1: {
    title: '独自に定義した例外(1)',
    program: `fun main() {
    val m = MyTurtle()
    m.drawLine()
    m.drawLine()
}

class OutOfBoardException : Exception()

class MyTurtle {
    val t = Turtle(<0-6>, <0-3>)

    fun drawLine() {
        try {
            for (i in 0 until 4) {
                if (!this.t.前に進めるか()) {
                    throw OutOfBoardException()
                }
                this.t.前に進む()
            }
        } catch (e: Exception) {
            this.t.右を向く()
            this.t.前に進む()
        }
    }
}`,
  },
  kotlinOriginalException2: {
    title: '独自に定義した例外(2)',
    program: `fun main() {
    val m = MyTurtle()
    try {
        m.drawLine()
        m.drawLine()
    } catch (e: OutOfBoardException) {
        m.t.右を向く()
        m.t.前に進む()
    }
}

class MyTurtle {
    val t = Turtle(<0-6>, <0-3>)

    fun drawLine() {
        for (i in 0 until 4) {
            if (!this.t.前に進めるか()) {
                throw OutOfBoardException("edge of the board")
            }
            this.t.前に進む()
        }
    }
}

class OutOfBoardException(message: String) : Exception(message)`,
  },
  kotlinOriginalException3: {
    title: '独自に定義した例外(3)',
    program: `fun main() {
    val m = MyTurtle()
    try {
        m.drawSquare()
    } catch (e: OutOfBoardException) {
        m.t.右を向く()
        m.t.前に進む()
    } catch (e: ColoredException) {
        m.t.前に進む()
        m.t.左を向く()
    }
}

class OutOfBoardException : Exception()
class ColoredException : Exception()

class MyTurtle {
    val t = Turtle(<0-6>, <0-6>)

    fun drawSquare() {
        for (i in 0 until 4) {
            if (!this.t.前に進めるか()) {
                throw OutOfBoardException()
            }
            if (this.t.前のマスが塗られているか()) {
                throw ColoredException()
            }
            this.t.前に進む()
            this.t.右を向く()
        }
    }
}`,
  },
  kotlinOriginalException4: {
    title: '独自に定義した例外(4)',
    program: `fun main() {
    val m = MyTurtle()
    try {
        m.drawSquare()
    } catch (e: Exception) {
        m.t.左を向く()
        m.t.左を向く()
        m.t.前に進む()
    }
}

class OutOfBoardException : Exception()
class ColoredException : Exception()

class MyTurtle {
    val t = Turtle(<5-7>, <0-5>)

    fun drawSquare() {
        for (i in 0 until 4) {
            for (j in 0 until 2) {
                if (!this.t.前に進めるか()) {
                    throw OutOfBoardException()
                }
                if (this.t.前のマスが塗られているか()) {
                    throw ColoredException()
                }
                this.t.前に進む()
            }
            this.t.右を向く()
        }
    }
}`,
  },
  kotlinOriginalException5: {
    title: '独自に定義した例外(5)',
    program: `fun main() {
    val m = MyTurtle()
    for (n in 0 until 3) {
        try {
            m.drawSquare(n + 1)
        } catch (e: OutOfBoardException) {
            m.t.右を向く()
            m.t.右を向く()
        } catch (e: ColoredException) {
            m.t.前に進む()
            m.t.前に進む()
        }
    }
}

class OutOfBoardException : Exception()
class ColoredException : Exception()

class MyTurtle {
    val t = Turtle(<3-6>, 5)

    fun drawSquare(size: Int) {
        for (i in 0 until 4) {
            for (j in 0 until size) {
                if (!this.t.前に進めるか()) {
                    throw OutOfBoardException()
                }
                if (this.t.前のマスが塗られているか()) {
                    throw ColoredException()
                }
                this.t.前に進む()
            }
            this.t.右を向く()
        }
    }
}`,
  },
  kotlinChallengeII7ValidateBeforeMove: {
    title: '引数を確かめて投げる例外',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-6>)
    try {
        advance(t, -1)
        t.左を向く()
    } catch (e: RuntimeException) {
        t.右を向く()
        t.前に進む()
    }
    advance(t, 2)
    t.左を向く()
    t.前に進む()
}

fun advance(t: Turtle, count: Int) {
    if (count < 0) {
        throw RuntimeException()
    }
    for (i in 0 until count) {
        t.前に進む()
    }
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7PartialProgress: {
    title: '関数の途中で起きる例外',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    try {
        risky(t, 0)
        t.後に戻る()
    } catch (e: RuntimeException) {
        t.右を向く()
        t.前に進む()
    }
    t.左を向く()
    t.前に進む()
    t.後に戻る()
    t.右を向く()
}

fun risky(t: Turtle, count: Int) {
    t.前に進む()
    if (count == 0) {
        throw RuntimeException()
    }
    t.左を向く()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7SkippedTrySuffix: {
    title: '飛ばされるtryの残り',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-5>)
    var remaining = 1
    try {
        t.前に進む()
        remaining--
        reject(remaining)
        t.左を向く()
        t.前に進む()
    } catch (e: RuntimeException) {
        t.右を向く()
        t.前に進む()
    }
    t.左を向く()
    t.前に進む()
    t.後に戻る()
}

fun reject(value: Int) {
    if (value == 0) {
        throw RuntimeException()
    }
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7LocalRecovery: {
    title: '関数の中で受け止める例外',
    program: `fun main() {
    val t = Turtle(<1-6>, <0-6>)
    visit(t, 0)
    t.前に進む()
    visit(t, 1)
    t.右を向く()
    t.前に進む()
}

fun visit(t: Turtle, value: Int) {
    try {
        t.前に進む()
        if (value == 0) {
            throw RuntimeException()
        }
        t.右を向く()
    } catch (e: RuntimeException) {
        t.左を向く()
        t.後に戻る()
    }
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7RethrowHeading: {
    title: '受け止めてから投げ直す',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-5>)
    try {
        inner(t, 1)
        t.左を向く()
    } catch (e: RuntimeException) {
        t.前に進む()
        t.前に進む()
    }
    t.左を向く()
    t.前に進む()
    t.後に戻る()
    t.右を向く()
}

fun inner(t: Turtle, n: Int) {
    try {
        t.前に進む()
        if (n == 1) {
            throw RuntimeException()
        }
    } catch (e: RuntimeException) {
        t.右を向く()
        throw e
    }
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7SecondRequestRejected: {
    title: '独自の例外で依頼を断る',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-4>)
    try {
        request(t, 1)
        request(t, 0)
        t.後に戻る()
    } catch (e: EmptyRequest) {
        t.右を向く()
        t.前に進む()
    }
    t.左を向く()
    t.前に進む()
    t.後に戻る()
}

fun request(t: Turtle, amount: Int) {
    if (amount == 0) {
        throw EmptyRequest("empty")
    }
    t.前に進む()
    t.前に進む()
}

class EmptyRequest(message: String) : RuntimeException(message)`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7BudgetException: {
    title: '残りを確かめる独自の例外',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-4>)
    var remaining = <1-3>
    try {
        for (i in 0 until 3) {
            check(remaining)
            t.前に進む()
            remaining--
        }
    } catch (e: NoBudget) {
        t.右を向く()
        t.前に進む()
    }
    t.左を向く()
    t.前に進む()
}

fun check(remaining: Int) {
    if (remaining <= 0) {
        throw NoBudget()
    }
}

class NoBudget : RuntimeException()`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7CatchEachIteration: {
    title: '繰り返しの中で受け止める例外',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-6>)
    for (i in 0 until 3) {
        try {
            check(i)
            t.前に進む()
        } catch (e: SkippedVisit) {
            t.右を向く()
        }
    }
    t.前に進む()
    t.左を向く()
}

fun check(n: Int) {
    if (n == 1) {
        throw SkippedVisit()
    }
}

class SkippedVisit : RuntimeException()`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7CatchWholeLoop: {
    title: '繰り返しを抜ける独自の例外',
    program: `fun main() {
    val t = Turtle(<0-6>, <0-4>)
    try {
        for (i in 0 until 4) {
            t.前に進む()
            check(i)
        }
    } catch (e: RouteFinished) {
        t.右を向く()
        t.前に進む()
    }
    t.左を向く()
    t.前に進む()
    t.後に戻る()
}

fun check(n: Int) {
    if (n == 1) {
        throw RouteFinished()
    }
}

class RouteFinished : RuntimeException()`,
    generation: generation.exceptions,
  },
  kotlinChallengeII7TranslatedException: {
    title: '別の例外に変えて投げる',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-5>)
    try {
        convert(t, 0)
        t.後に戻る()
    } catch (e: RouteAlert) {
        t.前に進む()
        t.左を向く()
        t.前に進む()
    }
    t.後に戻る()
    t.右を向く()
    t.前に進む()
}

fun convert(t: Turtle, n: Int) {
    try {
        t.前に進む()
        if (n == 0) {
            throw RuntimeException()
        }
    } catch (e: RuntimeException) {
        t.右を向く()
        throw RouteAlert()
    }
}

class RouteAlert : RuntimeException()`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
