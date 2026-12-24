import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinPackage1: {
    title: 'パッケージ(1)',
    program: `// このファイルの関数とクラスは、パッケージ turtle に属する。
package turtle

// パッケージ kotlin.math の関数 max を、max という名前で使えるようにする。
import kotlin.math.max

fun main() {
    val fast = FastTurtle()
    fast.drawLine()
}

open class MyTurtle {
    private val t = Turtle(<0-7>, <0-4>)

    fun drawLine() {
        for (i in 0 until this.length()) {
            this.t.前に進む()
        }
    }

    protected open fun length(): Int {
        return 2
    }
}

class FastTurtle : MyTurtle() {
    override fun length(): Int {
        return max(2, 3)
    }
}`,
  },
  kotlinPackage2: {
    title: 'パッケージ(2)',
    program: `package turtle

fun main() {
    val t = BoldLineTurtle()
    t.draw()
}

open class LineTurtle {
    protected val t = Turtle(<0-4>, <0-4>)

    fun draw() {
        for (i in 0 until 3) {
            this.forward()
        }
    }

    protected open fun forward() {
        this.t.前に進む()
    }
}

class BoldLineTurtle : LineTurtle() {
    override fun forward() {
        this.t.右を向く()
        this.t.前に進む()
        this.t.左を向く()
        this.t.前に進む()
        this.t.左を向く()
        this.t.前に進む()
        this.t.右を向く()
    }
}`,
  },
  kotlinPackage3: {
    title: 'パッケージ(3)',
    program: `package turtle

// パッケージ kotlin.math の関数 abs を、absolute という名前で使えるようにする。
import kotlin.math.abs as absolute

fun main() {
    val ts = arrayOf(LineTurtle(<0-3>, <0-4>), LongLineTurtle(<3-7>, 0))
    for (t in ts) {
        t.draw()
    }
}

// internal を付けたクラスは、同じモジュールの中からだけ使える。
internal open class LineTurtle(x: Int, y: Int) {
    protected val t = Turtle(x, y)

    fun draw() {
        for (i in 0 until absolute(-3)) {
            this.forward()
        }
    }

    protected open fun forward() {
        this.t.前に進む()
    }
}

internal class LongLineTurtle(x: Int, y: Int) : LineTurtle(x, y) {
    override fun forward() {
        this.t.前に進む()
        this.t.前に進む()
    }
}`,
  },
  kotlinOverload1: {
    title: 'オーバーロード(1)',
    program: `fun main() {
    val t = CurveTurtle()
    t.drawCurve()
}

open class MyTurtle {
    val t = Turtle(<0-5>, <0-4>)

    fun drawLine(steps: Int) {
        for (i in 0 until steps) {
            this.t.前に進む()
        }
    }

    fun drawLine() {
        this.drawLine(2)
    }
}

class CurveTurtle : MyTurtle() {
    fun drawCurve() {
        this.drawLine(3)
        this.t.右を向く()
        this.drawLine()
    }
}`,
  },
  kotlinOverload2: {
    title: 'オーバーロード(2)',
    program: `fun main() {
    val t = MyTurtle()
    t.operate(0)
    t.operate("right")
    t.operate("up")
    t.operate(1)
    t.operate(0)
}

class MyTurtle {
    private val t = Turtle(<0-5>, <0-4>)

    fun operate(n: Int) {
        if (n == 0) {
            this.t.前に進む()
        } else if (n == 1) {
            this.t.右を向く()
            this.t.前に進む()
            this.t.左を向く()
        }
    }

    fun operate(s: String) {
        if (s == "up") {
            this.operate(0)
        } else if (s == "right") {
            this.operate(1)
        }
    }
}`,
  },
  kotlinOverload3: {
    title: 'オーバーロード(3)',
    program: `fun main() {
    val t = MyTurtle()
    t.drawLine(max(2, 3))
    t.t.右を向く()
    t.drawLine(max(2, 3, 4))
    t.t.右を向く()
    t.drawLine(max(2, 1))
    t.t.右を向く()
    t.drawLine(max(3, 2, 1))
    t.t.右を向く()
}

fun max(a: Int, b: Int): Int {
    if (a > b) {
        return a
    } else {
        return b
    }
}

fun max(a: Int, b: Int, c: Int): Int {
    if (a >= b && a >= c) {
        return a
    } else if (b >= c) {
        return b
    } else {
        return c
    }
}

class MyTurtle {
    val t = Turtle(<0-3>, <0-4>)

    fun drawLine(steps: Int) {
        for (i in 0 until steps) {
            this.t.前に進む()
        }
    }
}`,
  },
  kotlinOverload4: {
    title: 'オーバーロード(4)',
    program: `fun main() {
    val t = MyTurtle()
    t.move(2)
    t.move(dy = 3, dx = 1)
    t.move(-3)
    t.move(-1, 0)
    t.move(4, 2)
    t.move(0, -4)
}

class MyTurtle {
    private val t = Turtle(<0-3>, <0-2>)

    fun move(dy: Int) {
        // 引数 dy は変えられないので、変えられるコピーを作る。
        var y = dy
        while (y > 0) {
            y--
            this.t.前に進む()
        }
        while (y < 0) {
            y++
            this.t.後に戻る()
        }
    }

    fun move(dx: Int, dy: Int) {
        this.move(dy)
        if (dx != 0) {
            this.t.右を向く()
            var x = dx
            while (x > 0) {
                x--
                this.t.前に進む()
            }
            while (x < 0) {
                x++
                this.t.後に戻る()
            }
            this.t.左を向く()
        }
    }
}`,
  },
  kotlinOverloadAndOverride1: {
    title: 'オーバーロードとオーバーライド(1)',
    program: `fun main() {
    val m2: MyTurtle = MyTurtle2(<0-3>, 2)
    m2.drawLine()
    val m3: MyTurtle = MyTurtle3(<0-4>, 0)
    m3.drawLine()
    val ms = arrayOf(m2, m3)
    for (m in ms) {
        m.t.右を向く()
        m.drawLine()
    }
}

open class MyTurtle(x: Int, y: Int) {
    val t = Turtle(x, y)

    fun drawLine(steps: Int) {
        for (i in 0 until steps) {
            this.t.前に進む()
        }
    }

    open fun drawLine() {
        this.drawLine(2)
    }
}

class MyTurtle2(x: Int, y: Int) : MyTurtle(x, y) {
    override fun drawLine() {
        this.drawLine(4)
    }
}

class MyTurtle3(x: Int, y: Int) : MyTurtle(x, y) {
    override fun drawLine() {
        this.drawLine(3)
    }
}`,
  },
  kotlinOverloadAndOverride2: {
    title: 'オーバーロードとオーバーライド(2)',
    program: `fun main() {
    val m2: MyTurtle = MyTurtle2(<0-4>, 3)
    m2.drawLine(2)
    val m3: MyTurtle = MyTurtle3(<0-3>, 0)
    m3.drawLine(1)
    val ms = arrayOf(m2, m3)
    for (m in ms) {
        m.t.右を向く()
        m.drawLine()
    }
}

open class MyTurtle(x: Int, y: Int) {
    val t = Turtle(x, y)

    fun drawLine(steps: Int) {
        for (i in 0 until steps) {
            this.t.前に進む()
        }
    }

    open fun drawLine() {
        this.drawLine(2)
    }
}

class MyTurtle2(x: Int, y: Int) : MyTurtle(x, y) {
    override fun drawLine() {
        this.drawLine(3)
    }
}

class MyTurtle3(x: Int, y: Int) : MyTurtle(x, y) {
    override fun drawLine() {
        this.drawLine(4)
    }
}`,
  },
  kotlinOverloadAndOverride3: {
    title: 'オーバーロードとオーバーライド(3)',
    program: `fun main() {
    val m1 = MyTurtle(<0-5>, 2)
    m1.drawLine(4)
    val m2: MyTurtle = MyTurtle2(<0-4>, 0)
    m2.drawLine(3)
    val m3: MyTurtle = MyTurtle3(0, 0)
    m3.drawLine(1)
    val ms = arrayOf(m1, m2, m3)
    for (m in ms) {
        m.t.右を向く()
        m.drawLine()
    }
}

open class MyTurtle(x: Int, y: Int) {
    val t = Turtle(x, y)

    open fun drawLine(steps: Int) {
        for (i in 0 until steps) {
            this.t.前に進む()
        }
    }

    open fun drawLine() {
        this.drawLine(2)
    }
}

open class MyTurtle2(x: Int, y: Int) : MyTurtle(x, y) {
    override fun drawLine() {
        this.drawLine(3)
    }
}

class MyTurtle3(x: Int, y: Int) : MyTurtle2(x, y) {
    override fun drawLine(steps: Int) {
        // MyTurtle クラスの drawLine(steps: Int) を呼ぶ。
        super.drawLine(steps * 2)
    }
}`,
  },
  kotlinChallengeII6StoredDefault: {
    title: 'プロパティを既定値にする引数',
    program: `fun main() {
    val d = Dial()
    d.act()
    d.amount = 0
    d.act()
    d.act(1)
    d.amount = 2
    d.act()
}

class Dial {
    val t = Turtle(<1-6>, <0-6>)
    var amount = 1

    fun act(value: Int = this.amount) {
        if (value > 0) {
            this.t.前に進む()
        }
        this.t.右を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6BooleanAndNumber: {
    title: '論理値と整数で選ばれる関数',
    program: `fun main() {
    val d = Dial()
    d.set(1)
    d.set(true)
    d.move()
    d.set(false)
    d.move()
    d.set(0)
    d.move()
}

class Dial {
    val t = Turtle(<0-5>, <0-7>)
    var count = 0
    var right = false

    fun set(value: Int) {
        this.count = value
    }

    fun set(value: Boolean) {
        this.right = value
    }

    fun move() {
        if (this.right) {
            this.t.右を向く()
        }
        if (this.count > 0) {
            this.t.前に進む()
        }
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6OneAndTwoFields: {
    title: '引数の数で選ばれる関数',
    program: `fun main() {
    val d = Dial()
    d.change(2, 1)
    d.move()
    d.change(0)
    d.move()
    d.change(1, 2)
    d.move()
}

class Dial {
    val t = Turtle(<0-6>, <0-6>)
    var left = 0
    var right = 0

    fun change(value: Int) {
        this.left = value
    }

    fun change(first: Int, second: Int) {
        this.left = first
        this.right = second
    }

    fun move() {
        if (this.left > this.right) {
            this.t.右を向く()
        } else {
            this.t.左を向く()
        }
        this.t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6ObjectOrDefault: {
    title: '引数で渡す亀と預けた亀',
    program: `fun main() {
    val a = Turtle(<0-3>, <1-4>)
    val b = Turtle(<4-6>, 2)
    val d = Dial(a)
    d.draw()
    d.draw(b)
    a.後に戻る()
    d.draw()
    b.左を向く()
}

class Dial(val saved: Turtle) {
    fun draw() {
        this.draw(this.saved)
    }

    fun draw(target: Turtle) {
        target.右を向く()
        target.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6TextAndCount: {
    title: '名前付き引数と既定値',
    program: `fun main() {
    val d = Dial()
    d.command(1)
    d.move()
    d.command(turn = true)
    d.move()
    d.command(0)
    d.move()
    d.command(turn = true)
}

class Dial {
    val t = Turtle(<0-7>, <0-5>)
    var count = 0

    fun command(value: Int = this.count, turn: Boolean = false) {
        this.count = value
        if (turn) {
            this.t.右を向く()
        }
    }

    fun move() {
        if (this.count == 1) {
            this.t.前に進む()
        }
        this.t.左を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6InheritedSignature: {
    title: '親と子で引数の数が違う関数',
    program: `fun main() {
    val d = Child()
    d.act(1)
    d.act()
    d.act(0)
    d.act()
    d.t.左を向く()
    d.t.前に進む()
}

open class Parent {
    val t = Turtle(<1-7>, <0-4>)

    fun act(value: Int) {
        if (value > 0) {
            this.t.前に進む()
        }
        this.t.右を向く()
    }
}

class Child : Parent() {
    fun act() {
        this.t.左を向く()
        this.t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6DelegatedOverride: {
    title: '親の関数から呼ぶ子のオーバーライド',
    program: `fun main() {
    val d: Parent = Child()
    d.act()
    d.act(0)
    d.act()
}

open class Parent {
    val t = Turtle(<1-6>, <0-7>)

    fun act() {
        this.act(1)
        this.t.右を向く()
    }

    open fun act(value: Int) {
        this.t.前に進む()
    }
}

class Child : Parent() {
    override fun act(value: Int) {
        if (value > 0) {
            this.t.左を向く()
        }
        this.t.前に進む()
        this.t.右を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6ChosenSuperSignature: {
    title: 'superで呼ぶ親のオーバーロード',
    program: `fun main() {
    val d = Child()
    d.act()
    d.act(1)
    d.act()
}

open class Parent {
    val t = Turtle(<0-4>, <1-6>)

    open fun act() {
        this.t.左を向く()
        this.t.前に進む()
    }

    fun act(value: Int) {
        if (value == 1) {
            this.t.右を向く()
        }
        this.t.前に進む()
    }
}

class Child : Parent() {
    override fun act() {
        super.act(1)
        this.t.左を向く()
        this.t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6ArrayOrScalar: {
    title: '配列と整数のオーバーロード',
    program: `fun main() {
    val d = Dial()
    val values = intArrayOf(1, 2)
    d.load(values)
    d.move()
    d.load(1)
    d.move()
    values[0] = 0
    d.load(values)
    d.move()
}

class Dial {
    val t = Turtle(<0-5>, <1-7>)
    var amount = 0

    fun load(value: Int) {
        this.amount = value
    }

    fun load(values: IntArray) {
        this.amount = values[0] + values[1]
    }

    fun move() {
        if (this.amount > 1) {
            this.t.右を向く()
        }
        this.t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII6ArgumentOrder: {
    title: '引数の型の順で選ばれる関数',
    program: `fun main() {
    val a = Turtle(<0-4>, 2)
    val b = Turtle(<1-6>, 4)
    Order.act(1, a)
    Order.act(b, 1)
    Order.act(0, b)
    Order.act(a, 0)
    a.前に進む()
    b.後に戻る()
}

object Order {
    fun act(value: Int, target: Turtle) {
        if (value == 1) {
            target.右を向く()
        }
        target.前に進む()
    }

    fun act(target: Turtle, value: Int) {
        target.前に進む()
        if (value == 1) {
            target.左を向く()
        }
    }
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
