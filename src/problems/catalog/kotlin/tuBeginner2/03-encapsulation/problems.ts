import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinEncapsulation: {
    title: 'カプセル化(1)',
    program: `fun main() {
    val t = MyTurtle()
    t.moveForward()
    t.changeSpeed(<1-4>)
    t.moveForward()
}

class MyTurtle {
    private val t = Turtle(<0-7>, 0)
    private var speed = 2

    fun moveForward() {
        for (i in 0 until speed) {
            t.前に進む()
        }
    }

    fun changeSpeed(speed: Int) {
        this.speed = speed
    }
}`,
  },
  kotlinEncapsulationPrivateSet: {
    title: 'カプセル化(2)',
    program: `fun main() {
    val t = MyTurtle()
    t.moveForward(<1-3>)
    t.turnRight()
    t.moveForward(t.steps)
}

class MyTurtle {
    private val t = Turtle(<0-3>, <0-3>)
    var steps = 0
        private set

    fun moveForward(n: Int) {
        for (i in 0 until n) {
            t.前に進む()
            steps++
        }
    }

    fun turnRight() {
        t.右を向く()
    }
}`,
  },
  kotlinWithoutEncapsulation: {
    title: 'カプセル化なし(1)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-4>)
    drawSquare(t, 2)
    drawSquare(t, <3-5>)
}

fun drawSquare(t: Turtle, size: Int) {
    for (i in 0 until 4) {
        for (j in 0 until size - 1) {
            t.前に進む()
        }
        t.右を向く()
    }
}`,
  },
  kotlinWithoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-4>)
    drawCurve(t, <2-4>)
}

fun drawCurve(t: Turtle, speed: Int) {
    drawLine(t, speed)
    t.右を向く()
    drawLine(t, speed)
}

fun drawLine(t: Turtle, speed: Int) {
    for (i in 0 until speed) {
        t.前に進む()
    }
}`,
  },
  kotlinWithEncapsulation2: {
    title: 'カプセル化あり(1)',
    program: `fun main() {
    val t = CurveTurtle()
    t.draw(<1-3>)
}

class CurveTurtle {
    private val t = Turtle(<0-5>, <0-5>)

    fun draw(speed: Int) {
        drawLine(speed)
        t.右を向く()
        drawLine(speed)
    }

    private fun drawLine(speed: Int) {
        for (i in 0 until speed) {
            t.前に進む()
        }
    }
}`,
  },
  kotlinWithEncapsulation3: {
    title: 'カプセル化あり(2)',
    program: `fun main() {
    var t = MyTurtle(<0-3>, 0, <1-3>)
    t.moveForward()
    t.moveForward()
    // 参照されなくなった亀は、盤面から消えることとする。
    t = MyTurtle(<4-7>, 2, t.speed * 2)
    t.moveForward()
}

class MyTurtle(x: Int, y: Int, val speed: Int) {
    private val t = Turtle(x, y)

    fun moveForward() {
        for (i in 0 until speed) {
            t.前に進む()
        }
    }
}`,
  },
  kotlinWithEncapsulation4: {
    title: 'カプセル化あり(3)',
    program: `fun main() {
    val t = MyTurtle(<0-7>, 0, 2)
    t.moveForward()
    t.speed = t.speed * 3 / 2
    t.moveForward()
    t.speed = -1
    t.moveForward()
    t.speed = 99
    t.moveBackward()
}

class MyTurtle(x: Int, y: Int, speed: Int) {
    private val t = Turtle(x, y)
    var speed = 0
        set(value) {
            if (value < 0) field = 0
            else if (5 < value) field = 5
            else field = value
        }

    init {
        this.speed = speed
    }

    fun moveForward() {
        for (i in 0 until speed) {
            t.前に進む()
        }
    }

    fun moveBackward() {
        for (i in 0 until speed) {
            t.後に戻る()
        }
    }
}`,
  },
  kotlinWithEncapsulation5: {
    title: 'カプセル化あり(4)',
    program: `import kotlin.math.abs

fun main() {
    val t = MyTurtle(<0-7>, 0, <2-4>)
    t.moveForward()
    t.speed = -2
    t.moveForward()
    t.speed = 5
    t.moveForward()
}

class MyTurtle(x: Int, y: Int, speed: Int) {
    private val t = Turtle(x, y)
    var speed = speed
        set(value) {
            if (field * value < 0) {
                t.右を向く()
                t.右を向く()
            }
            field = value
        }
    // abs(speed)は、speedの絶対値を返す。
    private val distance: Int
        get() = abs(speed)

    fun moveForward() {
        for (i in 0 until distance) {
            t.前に進む()
        }
    }
}`,
  },
  kotlinWithEncapsulation6: {
    title: 'カプセル化あり(5)',
    program: `fun main() {
    val t = MyTurtle(<0-7>, 3)
    t.moveForward()
    t.moveForward()
    t.teleport(<0-7>, 0)
    t.moveForward()
    t.teleport(6, 6)
}

class MyTurtle(x: Int, y: Int) {
    private var t = Turtle(x, y)

    fun moveForward() {
        t.前に進む()
    }

    fun teleport(x: Int, y: Int) {
        // 参照されなくなった元の亀は、盤面から消えることとする。
        t = Turtle(x, y)
    }
}`,
  },
  kotlinWithEncapsulation7: {
    title: 'カプセル化あり(6)',
    program: `fun main() {
    val t = MyTurtle(<0-6>, <0-4>)
    t.operation = "FFRFR"
    t.operate()
    t.operation = "ABC"
    t.operate()
}

class MyTurtle(x: Int, y: Int) {
    private val t = Turtle(x, y)
    var operation = "F"

    fun operate() {
        for (i in 0 until operation.length) {
            when (operation[i]) {
                'F' -> t.前に進む()
                'B' -> t.後に戻る()
                'R' -> t.右を向く()
                'L' -> t.左を向く()
            }
        }
    }
}`,
  },
  kotlinChallengeII3RejectRequest: {
    title: '範囲外の値を拒むセッター',
    program: `fun main() {
    val v = Vault()
    v.amount = 2
    v.use()
    v.amount = 4
    v.use()
    v.amount = 0
    v.use()
    v.use()
}

class Vault {
    private val t = Turtle(<0-6>, <0-6>)
    var amount = 1
        set(value) {
            if (value >= 0 && value <= 2) {
                field = value
            }
        }

    fun use() {
        if (amount == 2) {
            t.前に進む()
        }
        t.右を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3SpendRequest: {
    title: '足りないときは使えない残り回数',
    program: `fun main() {
    val v = Vault()
    v.spend(2)
    v.spend(2)
    v.spend(1)
    v.spend(1)
}

class Vault {
    private val t = Turtle(<0-7>, <0-6>)
    private var left = 3

    fun spend(requested: Int) {
        if (requested <= left) {
            left -= requested
            t.前に進む()
        }
        t.右を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3ToggleMode: {
    title: '関数で切り替える非公開の設定',
    program: `fun main() {
    val v = Vault()
    v.move()
    v.toggle()
    v.move()
    v.move()
    v.toggle()
    v.move()
}

class Vault {
    private val t = Turtle(<0-6>, <0-5>)
    private var right = true

    fun toggle() {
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
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3ResetCounter: {
    title: '回数だけを初めに戻す',
    program: `fun main() {
    val v = Vault()
    v.pulse()
    v.pulse()
    v.reset()
    v.pulse()
}

class Vault {
    private val t = Turtle(<0-5>, <1-7>)
    private var count = 0

    fun reset() {
        count = 0
    }

    fun pulse() {
        count++
        if (count == 1) {
            t.右を向く()
        }
        t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3SavedGetter: {
    title: '外から読むだけのプロパティ',
    program: `fun main() {
    val v = Vault()
    val saved = v.count
    v.increase()
    v.choose(saved)
    val current = v.count
    v.choose(current)
    v.increase()
    v.choose(saved)
}

class Vault {
    private val t = Turtle(<0-5>, <0-4>)
    var count = 1
        private set

    fun increase() {
        count++
        t.前に進む()
    }

    fun choose(saved: Int) {
        if (saved < count) {
            t.右を向く()
        } else {
            t.左を向く()
        }
        t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3TransferCredit: {
    title: '取り出した値を預け直す',
    program: `fun main() {
    val v = Vault()
    val taken = v.withdraw()
    v.mark()
    v.deposit(taken)
    v.mark()
    v.mark()
}

class Vault {
    private val t = Turtle(<0-6>, <1-7>)
    private var credit = 2

    fun withdraw(): Int {
        val old = credit
        credit = 0
        return old
    }

    fun deposit(value: Int) {
        credit += value
    }

    fun mark() {
        if (credit > 1) {
            t.前に進む()
        }
        t.右を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3PairedUpdate: {
    title: '二つの状態を一緒に更新する',
    program: `fun main() {
    val v = Vault()
    v.resize(2, 1)
    v.mark()
    v.resize(1, 2)
    v.mark()
    v.mark()
}

class Vault {
    private val t = Turtle(<0-4>, <0-7>)
    private var width = 1
    private var height = 2

    fun resize(width: Int, height: Int) {
        this.width = width
        this.height = height
    }

    fun mark() {
        if (width > height) {
            t.右を向く()
        }
        t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3ThresholdPulse: {
    title: '要求をためてから動く',
    program: `fun main() {
    val v = Vault()
    v.request()
    v.request()
    v.request()
    v.request()
}

class Vault {
    private val t = Turtle(<0-6>, <0-6>)
    private var pending = 0

    fun request() {
        pending++
        if (pending == 2) {
            t.前に進む()
            t.右を向く()
            pending = 0
        }
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3BoundedChanges: {
    title: '上限と下限のある増減',
    program: `fun main() {
    val v = Vault()
    v.raise()
    v.raise()
    v.mark()
    v.lower()
    v.mark()
    v.raise()
    v.mark()
}

class Vault {
    private val t = Turtle(<0-5>, <1-7>)
    private var level = 1

    fun raise() {
        if (level < 2) {
            level++
        }
    }

    fun lower() {
        if (level > 0) {
            level--
        }
    }

    fun mark() {
        if (level == 2) {
            t.右を向く()
        }
        t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII3ConsumeOldValue: {
    title: '古い値を返してから更新する',
    program: `fun main() {
    val v = Vault()
    val first = v.take()
    v.mark(first)
    val second = v.take()
    v.mark(second)
    v.mark(second + 1)
}

class Vault {
    private val t = Turtle(<0-5>, <1-7>)
    private var next = 1

    fun take(): Int {
        val old = next
        next++
        return old
    }

    fun mark(value: Int) {
        if (value == next) {
            t.左を向く()
        } else {
            t.右を向く()
        }
        t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
