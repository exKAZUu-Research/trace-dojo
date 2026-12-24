import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinInheritance1: {
    title: '継承(1)',
    program: `fun main() {
    val t = CurveTurtle()
    t.drawCurve()
}

open class MyTurtle {
    val t = Turtle(<0-5>, <0-5>)

    fun drawLine() {
        this.t.前に進む()
        this.t.前に進む()
    }
}

class CurveTurtle : MyTurtle() {
    fun drawCurve() {
        this.drawLine()
        this.t.右を向く()
        this.drawLine()
    }
}`,
  },
  kotlinInheritance2: {
    title: '継承(2)',
    program: `fun main() {
    val t = CurveTurtle(<0-5>)
    t.drawCurve()
}

open class MyTurtle(x: Int, y: Int) {
    val t = Turtle(x, y)

    fun drawLine() {
        this.t.前に進む()
        this.t.前に進む()
    }
}

class CurveTurtle(p: Int) : MyTurtle(p, p) {
    fun drawCurve() {
        this.drawLine()
        this.t.右を向く()
        this.drawLine()
    }
}`,
  },
  kotlinInheritance3: {
    title: '継承(3)',
    program: `fun main() {
    val t = CurveTurtle(<0-2>)
    t.drawCurve()
    t.drawLine()
}

open class MyTurtle(x: Int, y: Int) {
    val t = Turtle(x, y)

    fun drawLine() {
        this.t.前に進む()
        this.t.前に進む()
    }
}

class CurveTurtle(p: Int) : MyTurtle(p + 1, p + <1-4>) {
    fun drawCurve() {
        this.drawLine()
        this.t.右を向く()
        this.drawLine()
    }
}`,
  },
  kotlinInheritance4: {
    title: '継承(4)',
    program: `fun main() {
    val t = SquareTurtle()
    t.drawSquare()
}

open class MyTurtle {
    val t = Turtle(<0-5>, <0-5>)

    fun drawLine() {
        this.t.前に進む()
        this.t.前に進む()
    }
}

open class CurveTurtle : MyTurtle() {
    fun drawCurve() {
        this.drawLine()
        this.t.右を向く()
        this.drawLine()
    }
}

class SquareTurtle : CurveTurtle() {
    fun drawSquare() {
        this.drawCurve()
        this.t.右を向く()
        this.drawCurve()
    }
}`,
  },
  kotlinOverride1: {
    title: 'オーバーライド(1)',
    program: `fun main() {
    val t = FastTurtle()
    t.drawLine()
}

open class MyTurtle {
    val t = Turtle(<0-7>, <0-4>)

    fun drawLine() {
        for (i in 0 until this.length()) {
            this.t.前に進む()
        }
    }

    open fun length(): Int {
        return 2
    }
}

class FastTurtle : MyTurtle() {
    override fun length(): Int {
        return 3
    }
}`,
  },
  kotlinOverride2: {
    title: 'オーバーライド(2)',
    program: `fun main() {
    val t = SuperFastTurtle()
    t.drawLine()
}

open class MyTurtle {
    val t = Turtle(<0-7>, <0-3>)

    fun drawLine() {
        for (i in 0 until this.length()) {
            this.t.前に進む()
        }
    }

    open fun length(): Int {
        return 2
    }
}

open class FastTurtle : MyTurtle() {
    override fun length(): Int {
        // 親クラス (MyTurtle) の length() を呼び出す。
        return super.length() + 1
    }
}

class SuperFastTurtle : FastTurtle() {
    override fun length(): Int {
        // 親クラス (FastTurtle) の length() を呼び出す。
        return super.length() + 1
    }
}`,
  },
  kotlinOverride3: {
    title: 'オーバーライド(3)',
    program: `fun main() {
    val t = FastCurveTurtle()
    t.draw()
}

open class MyTurtle {
    val t = Turtle(<0-4>, <0-4>)

    open fun draw() {
        for (i in 0 until this.length()) {
            this.t.前に進む()
        }
    }

    open fun length(): Int {
        return 2
    }
}

class FastCurveTurtle : MyTurtle() {
    override fun draw() {
        // 親クラス (MyTurtle) の draw() を呼び出す。
        super.draw()
        this.t.右を向く()
        // 親クラス (MyTurtle) の draw() を呼び出す。
        super.draw()
    }

    override fun length(): Int {
        // 親クラス (MyTurtle) の length() を呼び出す。
        return super.length() + 1
    }
}`,
  },
  kotlinPolymorphism1: {
    title: 'ポリモルフィズム(1)',
    program: `fun main() {
    val ts = arrayOf(MyTurtle(<4-7>, 0), FastTurtle(<1-4>))
    for (turtle in ts) {
        turtle.drawLine()
    }
}

open class MyTurtle(x: Int, y: Int) {
    val t = Turtle(x, y)

    fun drawLine() {
        for (i in 0 until this.length()) {
            this.t.前に進む()
        }
    }

    open fun length(): Int {
        return 2
    }
}

class FastTurtle(p: Int) : MyTurtle(p, p) {
    override fun length(): Int {
        return 3
    }
}`,
  },
  kotlinPolymorphism2: {
    title: 'ポリモルフィズム(2)',
    program: `fun main() {
    val ts = arrayOf(FastTurtle(<2-4>), CurveTurtle(<0-2>))
    for (turtle in ts) {
        turtle.draw()
    }
}

open class MyTurtle(x: Int, y: Int) {
    val t = Turtle(x, y)

    open fun draw() {
        for (i in 0 until this.length()) {
            this.t.前に進む()
        }
    }

    open fun length(): Int {
        return 2
    }
}

class FastTurtle(p: Int) : MyTurtle(p, p) {
    override fun length(): Int {
        return 3
    }
}

class CurveTurtle(p: Int) : MyTurtle(p, p + 1) {
    override fun draw() {
        // 親クラス (MyTurtle) の draw() を呼び出す。
        super.draw()
        this.t.右を向く()
        // 親クラス (MyTurtle) の draw() を呼び出す。
        super.draw()
    }
}`,
  },
  kotlinPolymorphism3: {
    title: 'ポリモルフィズム(3)',
    program: `fun main() {
    val ts = arrayOf(MyTurtle(<3-5>, 0), FastTurtle(<1-4>), CurveTurtle(0))
    for (turtle in ts) {
        turtle.draw()
        turtle.t.右を向く()
        turtle.draw()
    }
}

open class MyTurtle(x: Int, y: Int) {
    val t = Turtle(x, y)

    open fun draw() {
        for (i in 0 until this.length()) {
            this.t.前に進む()
        }
    }

    open fun length(): Int {
        return 2
    }
}

class FastTurtle(p: Int) : MyTurtle(p, p) {
    override fun length(): Int {
        return 3
    }
}

class CurveTurtle(p: Int) : MyTurtle(p, p + 1) {
    override fun draw() {
        // 親クラス (MyTurtle) の draw() を呼び出す。
        super.draw()
        this.t.右を向く()
        // 親クラス (MyTurtle) の draw() を呼び出す。
        super.draw()
    }
}`,
  },
  kotlinChallengeII5ProtectedCounter: {
    title: '子クラスが変えるprotectedなプロパティ',
    program: `fun main() {
    val b = Boost()
    b.act()
    b.boost()
    b.act()
    b.act()
}

open class Base {
    protected val t = Turtle(<0-6>, <0-6>)
    protected var count = 0

    fun act() {
        this.count++
        if (this.count > 2) {
            this.t.右を向く()
        }
        this.t.前に進む()
    }
}

class Boost : Base() {
    fun boost() {
        this.count += 2
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5ReverseOrder: {
    title: 'オーバーライドした関数と元の関数',
    program: `fun main() {
    val a = Base(<1-5>, 2)
    val b: Base = Reverse(<1-5>, 4)
    a.act()
    b.act()
    a.act()
    b.act()
}

open class Base(x: Int, y: Int) {
    val t = Turtle(x, y)

    open fun act() {
        this.t.右を向く()
        this.t.前に進む()
    }
}

class Reverse(x: Int, y: Int) : Base(x, y) {
    override fun act() {
        this.t.前に進む()
        this.t.右を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5SuperSuffix: {
    title: 'superの後に足す処理',
    program: `fun main() {
    val a: Base = Returner()
    a.act()
    a.t.左を向く()
    a.act()
    a.t.前に進む()
}

open class Base {
    val t = Turtle(<0-6>, <0-5>)

    open fun act() {
        this.t.前に進む()
        this.t.右を向く()
        this.t.前に進む()
    }
}

class Returner : Base() {
    override fun act() {
        super.act()
        this.t.後に戻る()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5ConstructorTransform: {
    title: '親のコンストラクタへ渡す値とinit',
    program: `fun main() {
    val a = Shifted(1)
    a.act()
    a.act()
    a.t.左を向く()
    a.act()
}

open class Base(value: Int) {
    val t = Turtle(<0-6>, <0-5>)
    var mode = value

    fun act() {
        if (this.mode == 2) {
            this.t.右を向く()
        }
        this.t.前に進む()
        this.mode--
    }
}

class Shifted(value: Int) : Base(value + 1) {
    init {
        this.mode++
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5TemplateDispatch: {
    title: '親の関数から呼ばれる子のオーバーライド',
    program: `fun main() {
    val a: Base = Alternating()
    a.pair()
    a.pair()
}

open class Base {
    val t = Turtle(<0-5>, <0-6>)
    var count = 0

    open fun unit() {
        this.t.前に進む()
    }

    fun pair() {
        this.unit()
        this.unit()
    }
}

class Alternating : Base() {
    override fun unit() {
        this.count++
        if (this.count % 2 == 0) {
            this.t.右を向く()
        }
        this.t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5ReboundBase: {
    title: '抽象クラス型の変数を付け替える',
    program: `fun main() {
    val a = Left(<1-5>, 2)
    val b = Right(<1-5>, 4)
    var selected: Base = a
    selected.act()
    selected = b
    selected.act()
    selected = a
    selected.act()
    b.act()
}

abstract class Base(x: Int, y: Int) {
    val t = Turtle(x, y)

    abstract fun act()
}

class Left(x: Int, y: Int) : Base(x, y) {
    override fun act() {
        this.t.左を向く()
        this.t.前に進む()
    }
}

class Right(x: Int, y: Int) : Base(x, y) {
    override fun act() {
        this.t.前に進む()
        this.t.右を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5ArrayDispatch: {
    title: 'インターフェース型の配列から選ぶ',
    program: `fun main() {
    val a: Mover = Corner(<1-5>, 4)
    val b: Mover = Retreat(<1-5>, 2)
    val choices = arrayOf(b, a)
    val first = choices[0]
    val second = choices[1]
    first.act()
    second.act()
    first.act()
}

interface Mover {
    fun act()
}

class Corner(x: Int, y: Int) : Mover {
    val t = Turtle(x, y)

    override fun act() {
        this.t.右を向く()
        this.t.前に進む()
        this.t.左を向く()
    }
}

class Retreat(x: Int, y: Int) : Mover {
    val t = Turtle(x, y)

    override fun act() {
        this.t.後に戻る()
        this.t.左を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5MixedHelpers: {
    title: '一部だけオーバーライドした補助関数',
    program: `fun main() {
    val a: Base = Changed()
    a.draw()
    a.draw()
    a.t.右を向く()
}

open class Base {
    val t = Turtle(<0-7>, <0-3>)

    fun first() {
        this.t.前に進む()
        this.t.右を向く()
    }

    open fun second() {
        this.t.前に進む()
    }

    fun draw() {
        this.first()
        this.second()
    }
}

class Changed : Base() {
    override fun second() {
        this.t.左を向く()
        this.t.前に進む()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5SuperChain: {
    title: '三段階のsuper呼び出し',
    program: `fun main() {
    val a: Base = Last()
    a.act()
    a.t.右を向く()
    a.act()
    a.t.後に戻る()
}

open class Base {
    val t = Turtle(<0-5>, <0-6>)

    open fun act() {
        this.t.前に進む()
        this.t.右を向く()
    }
}

open class Middle : Base() {
    override fun act() {
        super.act()
        this.t.前に進む()
    }
}

class Last : Middle() {
    override fun act() {
        super.act()
        this.t.左を向く()
    }
}`,
    generation: generation.modifiers,
  },
  kotlinChallengeII5StateOverride: {
    title: '状態によって呼ぶsuper',
    program: `fun main() {
    val a: Base = Alternating()
    a.act()
    a.act()
    a.act()
    a.act()
}

open class Base {
    val t = Turtle(<0-5>, <0-6>)
    var count = 0

    open fun act() {
        this.t.前に進む()
    }
}

class Alternating : Base() {
    override fun act() {
        this.count++
        if (this.count % 2 == 1) {
            super.act()
        } else {
            this.t.右を向く()
            this.t.前に進む()
        }
    }
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
