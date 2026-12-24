import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinStaticMethod1: {
    title: 'companion objectの関数(1)',
    program: `fun main() {
    val t1 = Turtle(<0-3>, <0-5>)
    Controller.moveTwoSteps(t1)
    val t2 = Turtle(<3-7>, <0-5>)
    Controller.moveTwoSteps(t2)
}

class Controller {
    companion object {
        fun moveTwoSteps(t: Turtle) {
            t.前に進む()
            t.前に進む()
        }
    }
}`,
  },
  kotlinStaticMethod2: {
    title: 'companion objectの関数(2)',
    program: `fun main() {
    val t1 = Turtle(<0-3>, <0-4>)
    val t2 = Turtle(<3-7>, <0-5>)
    Controller.moveTwoSteps(t1)
    Controller.moveTwoSteps(t2)
    t1.前に進む()
}

class Controller {
    companion object {
        fun moveTwoSteps(t: Turtle) {
            t.前に進む()
            t.前に進む()
        }
    }
}`,
  },
  kotlinStaticMethod4: {
    title: 'companion objectの関数(3)',
    program: `fun main() {
    val t1 = Turtle(0, 0)
    val t2 = Turtle(1, 1)
    Controller.drawSquare(t1, <4-8>)
    val t3 = Turtle(2, 2)
    Controller.drawSquare(t2, <3-7>)
    Controller.drawSquare(t3, <2-6>)
}

class Controller {
    companion object {
        fun drawSquare(t: Turtle, size: Int) {
            for (i in 0 until 4) {
                drawLine(t, size - 1)
                t.右を向く()
            }
        }
    }
}

fun drawLine(t: Turtle, n: Int) {
    for (i in 0 until n) {
        t.前に進む()
    }
}`,
  },
  kotlinStaticField1: {
    title: 'companion objectのプロパティ(1)',
    program: `fun main() {
    val t1 = Turtle(<0-3>, <0-5>)
    Controller.moveTwoSteps(t1)
    val t2 = Turtle(<3-7>, <0-5>)
    Controller.moveTwoSteps(t2)
}

class Controller {
    companion object {
        var stepCount = 0

        fun moveTwoSteps(t: Turtle) {
            t.前に進む()
            stepCount++
            t.前に進む()
            stepCount++
        }
    }
}`,
  },
  kotlinStaticField2: {
    title: 'companion objectのプロパティ(2)',
    program: `fun main() {
    val t1 = MyTurtle(<0-3>)
    t1.moveForward()
    Settings.speed = <1-3>
    val t2 = MyTurtle(<3-7>)
    t1.moveForward()
    t2.moveForward()
}

class Settings {
    companion object {
        var speed = 3
    }
}

class MyTurtle(x: Int) {
    private val t = Turtle(x, 0)

    fun moveForward() {
        for (i in 0 until Settings.speed) {
            t.前に進む()
        }
    }
}`,
  },
  kotlinStaticField3: {
    title: 'companion objectのプロパティ(3)',
    program: `fun main() {
    val t1 = LineTurtle()
    val t2 = SquareTurtle()
    t1.drawLine()
    t2.drawSquare()
    Settings.speed = 3
    t1.drawLine()
}

class Settings {
    companion object {
        var speed = 2
    }
}

class LineTurtle {
    private val t = Turtle(<0-2>, <0-2>)

    fun drawLine() {
        for (i in 0 until Settings.speed) {
            t.前に進む()
        }
    }
}

class SquareTurtle {
    private val t = Turtle(<3-5>, <0-5>)

    fun drawSquare() {
        for (i in 0 until 4) {
            for (j in 0 until Settings.speed) {
                t.前に進む()
            }
            t.右を向く()
        }
    }
}`,
  },
  kotlinStaticField4: {
    title: 'companion objectのプロパティ(4)',
    program: `fun main() {
    val t1 = AcceleratedTurtle()
    val t2 = SquareTurtle()
    t1.drawLine()
    t2.drawSquare()
    Settings.speed = <1-3>
    t1.drawLine()
}

class Settings {
    companion object {
        var speed = 2
    }
}

class AcceleratedTurtle {
    private val t = Turtle(<0-2>, 0)

    fun drawLine() {
        for (i in 0 until Settings.speed) {
            t.前に進む()
        }
        Settings.speed++
    }
}

class SquareTurtle {
    private val t = Turtle(<2-4>, <0-4>)

    fun drawSquare() {
        for (i in 0 until 4) {
            for (j in 0 until Settings.speed) {
                t.前に進む()
            }
            t.右を向く()
        }
    }
}`,
  },
  kotlinStaticField5: {
    title: 'companion objectのプロパティ(5)',
    program: `fun main() {
    val t1 = SlowTurtle()
    val t2 = FastTurtle()
    t1.moveForward()
    t2.moveForward()
    Settings.additionalSpeed++
    t1.moveForward()
    t2.moveForward()
}

class Settings {
    companion object {
        var additionalSpeed = 0
    }
}

class SlowTurtle {
    private val t = Turtle(<0-3>, <0-4>)

    fun moveForward() {
        for (i in 0 until BASE + Settings.additionalSpeed) {
            t.前に進む()
        }
    }

    companion object {
        const val BASE = 1
    }
}

class FastTurtle {
    private val t = Turtle(<4-7>, <0-2>)

    fun moveForward() {
        for (i in 0 until BASE + Settings.additionalSpeed) {
            t.前に進む()
        }
    }

    companion object {
        const val BASE = 2
    }
}`,
  },
  kotlinStaticField6: {
    title: 'companion objectのプロパティ(6)',
    program: `fun main() {
    val t1 = MyTurtle(<0-3>, <0-3>)
    val t2 = MyTurtle(<4-7>, <0-4>)
    t1.moveForward()
    t2.moveForward()
    t1.base++
    Settings.additionalSpeed++
    t1.moveForward()
    t2.moveForward()
}

class Settings {
    companion object {
        var additionalSpeed = 0
    }
}

class MyTurtle(x: Int, y: Int) {
    private val turtle = Turtle(x, y)
    var base = 1

    fun moveForward() {
        for (i in 0 until base + Settings.additionalSpeed) {
            turtle.前に進む()
        }
    }
}`,
  },
  kotlinChallengeII4ConstructionTotal: {
    title: '作った数を数える共有の変数',
    program: `fun main() {
    val a = Shared(<0-2>)
    a.mark()
    val b = Shared(<3-6>)
    a.mark()
    b.mark()
    b.t.左を向く()
    b.t.前に進む()
}

class Shared(x: Int) {
    val t = Turtle(x, <0-6>)

    init {
        total++
    }

    fun mark() {
        if (total == 2) {
            t.右を向く()
        }
        t.前に進む()
    }

    companion object {
        var total = 0
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4CommonBudget: {
    title: '二つのインスタンスで残りを分ける',
    program: `fun main() {
    val a = Shared(<0-3>)
    val b = Shared(<4-6>)
    a.use()
    b.use()
    a.use()
    b.use()
}

class Shared(x: Int) {
    private val t = Turtle(x, <0-6>)

    init {
        t.右を向く()
    }

    fun use() {
        if (left > 0) {
            t.前に進む()
            left--
        }
        t.左を向く()
    }

    companion object {
        var left = 3
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4DefaultSnapshot: {
    title: '作った時点の共有の値を写す',
    program: `fun main() {
    val a = Shared(<3-5>)
    Shared.defaultMode = 2
    val b = Shared(<1-3>)
    a.move()
    b.move()
    a.move()
}

class Shared(x: Int) {
    private val t = Turtle(x, <1-7>)
    private val mode = defaultMode

    fun move() {
        if (mode == 1) {
            t.右を向く()
        } else {
            t.左を向く()
        }
        t.前に進む()
    }

    companion object {
        var defaultMode = 1
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4ResetShared: {
    title: '共有のカウンタを関数で戻す',
    program: `fun main() {
    val a = Shared(<0-3>)
    val b = Shared(<3-6>)
    a.act()
    b.act()
    Shared.reset()
    b.act()
}

class Shared(x: Int) {
    private val t = Turtle(x, <0-6>)

    init {
        t.右を向く()
    }

    fun act() {
        count++
        if (count == 1) {
            t.左を向く()
        }
        t.前に進む()
    }

    companion object {
        var count = 0

        fun reset() {
            count = 0
        }
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4PairUtility: {
    title: '二匹の亀を受け取る関数',
    program: `fun main() {
    val a = Turtle(<0-5>, <0-3>)
    val b = Turtle(<1-7>, 4)
    Utility.cross(a, b)
    a.前に進む()
    b.後に戻る()
    Utility.cross(b, a)
}

class Utility {
    companion object {
        fun cross(first: Turtle, second: Turtle) {
            first.右を向く()
            second.左を向く()
            first.前に進む()
            second.前に進む()
        }
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4SharedMode: {
    title: '一方が変えた設定をもう一方が使う',
    program: `fun main() {
    val a = Shared(<3-6>)
    val b = Shared(<1-3>)
    a.move()
    a.flip()
    b.move()
    b.flip()
    a.move()
}

class Shared(x: Int) {
    private val t = Turtle(x, <0-6>)

    init {
        t.前に進む()
    }

    fun flip() {
        right = !right
    }

    fun move() {
        if (right) {
            t.右を向く()
        } else {
            t.左を向く()
        }
        t.前に進む()
    }

    companion object {
        var right = true
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4LocalAndGlobal: {
    title: '個別の回数と全体の回数',
    program: `fun main() {
    val a = Shared(<0-3>)
    val b = Shared(<4-7>)
    a.act()
    b.act()
    a.act()
}

class Shared(x: Int) {
    private val t = Turtle(x, <0-6>)
    private var own = 0

    fun act() {
        own++
        total++
        if (own == total) {
            t.右を向く()
        }
        t.前に進む()
    }

    companion object {
        var total = 0
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4OffsetReturn: {
    title: '共有の差分を使う計算',
    program: `fun main() {
    val first = Offset.position(<0-2>)
    val a = Turtle(first, <0-6>)
    Offset.shift = 2
    val second = Offset.position(<1-4>)
    val b = Turtle(second, 2)
    a.前に進む()
    b.右を向く()
    b.前に進む()
    a.左を向く()
    a.前に進む()
    b.左を向く()
    b.前に進む()
}

class Offset {
    companion object {
        var shift = 1

        fun position(origin: Int) = origin + shift
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4IssuedNumber: {
    title: '作った順の番号を覚える',
    program: `fun main() {
    val a = Shared(<3-5>)
    val b = Shared(<1-3>)
    a.mark()
    b.mark()
    a.mark()
}

class Shared(x: Int) {
    private val t = Turtle(x, <1-7>)
    private val number = sequence

    init {
        sequence++
    }

    fun mark() {
        if (number == 0) {
            t.右を向く()
        } else {
            t.左を向く()
        }
        t.前に進む()
    }

    companion object {
        var sequence = 0
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII4ReadTiming: {
    title: '共有の値を保存してから更新する',
    program: `fun main() {
    val a = Shared(<0-3>)
    val b = Shared(<3-6>)
    val saved = Shared.count
    Shared.increment()
    a.compare(saved)
    b.compare(Shared.count)
    Shared.increment()
    b.compare(saved)
}

class Shared(x: Int) {
    private val t = Turtle(x, <0-6>)

    init {
        t.右を向く()
    }

    fun compare(old: Int) {
        if (old < count) {
            t.左を向く()
        }
        t.前に進む()
    }

    companion object {
        var count = 1

        fun increment() {
            count++
        }
    }
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
