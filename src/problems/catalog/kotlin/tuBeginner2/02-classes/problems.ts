import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinMakeClass1: {
    title: 'クラスを作ろう(1)',
    program: `fun main() {
    val t = MyTurtle()
    t.moveForward()
    t.speed = 1
    t.moveForward()
}

class MyTurtle {
    val t = Turtle(<0-7>, <0-3>)
    var speed = <2-4>

    fun moveForward() {
        for (i in 0 until speed) {
            t.前に進む()
        }
    }
}`,
  },
  kotlinMakeClass2: {
    title: 'クラスを作ろう(2)',
    program: `fun main() {
    val t = MyTurtle()
    t.moveDiagonally()
    t.speed = 2
    t.moveDiagonally()
}

class MyTurtle {
    val t = Turtle(<0-4>, <0-4>)
    var speed = 1

    fun moveDiagonally() {
        for (i in 0 until speed) {
            t.前に進む()
            t.右を向く()
            t.前に進む()
            t.左を向く()
        }
    }
}`,
  },
  kotlinMakeClass3: {
    title: 'クラスを作ろう(3)',
    program: `fun main() {
    val t = MyTurtle()
    t.drawSquare()
    t.size = 4
    t.drawSquare()
}

class MyTurtle {
    val t = Turtle(<0-4>, <0-4>)
    var size = 2

    fun drawSquare() {
        for (i in 0 until size * 4) {
            if (i % size == size - 1) {
                t.右を向く()
            } else {
                t.前に進む()
            }
        }
    }
}`,
  },
  kotlinMakeClass4: {
    title: 'クラスを作ろう(4)',
    program: `fun main() {
    val t = MyTurtle()
    t.moveForward()
    t.speed = 1
    t.turnRight()
    t.moveForward()
}

class MyTurtle {
    val fast = Turtle(<0-3>, <0-3>)
    val slow = Turtle(5, <0-5>)
    var speed = 2

    fun moveForward() {
        for (i in 0 until speed) {
            fast.前に進む()
            fast.前に進む()
            slow.前に進む()
        }
    }

    fun turnRight() {
        fast.右を向く()
        slow.右を向く()
    }
}`,
  },
  kotlinMakeClass5: {
    title: 'クラスを作ろう(5)',
    program: `fun main() {
    val t = MyTurtle()
    t.operate()
    t.operation = "LFFRFF"
    t.operate()
}

class MyTurtle {
    val t = Turtle(<0-3>, <0-3>)
    var operation = "FFRFF"

    fun operate() {
        for (i in 0 until operation.length) {
            when (operation[i]) {
                'F' -> t.前に進む()
                'R' -> t.右を向く()
                'L' -> t.左を向く()
            }
        }
    }
}`,
  },
  kotlinMakeClass6: {
    title: 'クラスを作ろう(6)',
    program: `fun main() {
    val t = MyTurtle()
    t.turnRight()
    t.moveForward()
    t.turnLeft()
    t.moveForward()
    t.moveForward()
}

class MyTurtle {
    val t = Turtle(<0-6>, <0-2>)
    var speed = 1

    fun moveForward() {
        for (i in 0 until speed)
            t.前に進む()
        speed++
    }

    fun turnRight() {
        t.右を向く()
    }

    fun turnLeft() {
        t.左を向く()
    }
}`,
  },
  kotlinConstructor1: {
    title: 'コンストラクタ(1)',
    program: `fun main() {
    val t = MyTurtle(<0-7>, <0-3>, <2-4>)
    t.moveForward()
    t.speed = 1
    t.moveForward()
}

class MyTurtle(x: Int, y: Int, var speed: Int) {
    val t = Turtle(x, y)

    fun moveForward() {
        for (i in 0 until speed) {
            t.前に進む()
        }
    }
}`,
  },
  kotlinConstructor2: {
    title: 'コンストラクタ(2)',
    program: `fun main() {
    val t = MyTurtle(<0-6>, <0-3>, "FRFLFFF")
    t.operate()
}

class MyTurtle(x: Int, y: Int, operation: String) {
    val t: Turtle
    val operation: String

    init {
        this.t = Turtle(x, y)
        this.operation = operation
    }

    fun operate() {
        for (i in 0 until operation.length) {
            when (operation[i]) {
                'F' -> t.前に進む()
                'R' -> t.右を向く()
                'L' -> t.左を向く()
            }
        }
    }
}`,
  },
  kotlinConstructor3: {
    title: 'コンストラクタ(3)',
    program: `fun main() {
    val t = MyTurtle(<2-4>)
    t.moveForward()
    t.turnRight()
    t.moveForward()
    t.moveForward()
    t.turnLeft()
}

class MyTurtle(x: Int, y: Int, var speed: Int) {
    val t = Turtle(x, y)

    constructor(speed: Int) : this(<0-4>, <0-4>, speed)

    fun moveForward() {
        for (i in 0 until speed)
            t.前に進む()
        speed--
    }

    fun turnRight() {
        t.右を向く()
    }

    fun turnLeft() {
        t.左を向く()
    }
}`,
  },
  kotlinConstructor4: {
    title: 'コンストラクタ(4)',
    program: `fun main() {
    val t1 = Turtle(<2-5>, 4)
    val t2 = Turtle(0, <0-3>)
    val mover = TurtleMover(t1)
    mover.moveSquare(3)
    mover.t = Turtle(<2-5>, 1)
    mover.moveSquare(3)
    mover.t = t2 // ガベージコレクションで亀が消えることとする。
    mover.moveSquare(2)
}

class TurtleMover(var t: Turtle) {
    fun moveSquare(size: Int) {
        for (i in 0 until size * 4) {
            if (i % size == size - 1) {
                t.右を向く()
            } else {
                t.前に進む()
            }
        }
    }
}`,
  },
  kotlinChallengeII2ConsumeMoves: {
    title: '残り回数を使うたびに減らす',
    program: `fun main() {
    val b = Budget(2)
    b.use()
    b.t.右を向く()
    b.use()
    b.use()
    b.t.左を向く()
    b.t.後に戻る()
}

class Budget(amount: Int) {
    val t = Turtle(<0-5>, <0-6>)
    var remaining = amount

    fun use() {
        if (remaining > 0) {
            t.前に進む()
            remaining--
        }
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2OrientedStart: {
    title: 'initブロックが決める向き',
    program: `fun main() {
    val c = Compass(<0-5>, <0-6>)
    c.advance()
    c.t.左を向く()
    c.advance()
    c.t.後に戻る()
    c.advance()
}

class Compass(x: Int, y: Int) {
    val t = Turtle(x, y)

    init {
        t.右を向く()
        t.前に進む()
    }

    fun advance() {
        t.前に進む()
        t.左を向く()
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2IndependentCounters: {
    title: 'それぞれが持つ呼び出し回数',
    program: `fun main() {
    val a = Counter(<0-3>)
    val b = Counter(<5-7>)
    a.tick()
    b.tick()
    a.tick()
    a.tick()
    b.t.右を向く()
}

class Counter(x: Int) {
    val t = Turtle(x, <0-6>)
    var count = 0

    fun tick() {
        count++
        if (count == 2) {
            t.右を向く()
        }
        t.前に進む()
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2FieldParameter: {
    title: '引数とプロパティに同じ名前',
    program: `fun main() {
    val m = Memory(1)
    m.store(2)
    m.t.右を向く()
    m.store(0)
    m.t.左を向く()
    m.store(1)
    m.t.後に戻る()
}

class Memory(var size: Int) {
    val t = Turtle(<0-6>, <0-5>)

    fun store(size: Int) {
        val total = size + this.size
        this.size = total - 1
        if (total > 1) {
            t.前に進む()
        }
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2StoredPartner: {
    title: '渡された亀をプロパティに保存',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-6>)
    val p = Partner(t)
    t.前に進む()
    p.corner()
    t.後に戻る()
    p.corner()
    t.左を向く()
    t.前に進む()
}

class Partner(source: Turtle) {
    val partner = source

    fun corner() {
        partner.右を向く()
        partner.前に進む()
        partner.左を向く()
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2DelayedRequest: {
    title: '前の要求を次の呼び出しで使う',
    program: `fun main() {
    val d = Delayed()
    d.request(1)
    d.t.右を向く()
    d.request(0)
    d.t.右を向く()
    d.request(2)
    d.request(0)
    d.t.左を向く()
    d.t.前に進む()
}

class Delayed {
    val t = Turtle(<0-5>, <1-7>)
    var previous = 0

    fun request(next: Int) {
        if (previous > 0) {
            t.前に進む()
        }
        previous = next
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2PairedFields: {
    title: '曲がるかどうかを決めるプロパティ',
    program: `fun main() {
    val signal = Signal()
    signal.act()
    signal.turn = true
    signal.act()
    signal.turn = false
    signal.act()
    signal.t.後に戻る()
}

class Signal {
    val t = Turtle(<0-5>, <0-6>)
    var turn = false
    var count = 0

    fun act() {
        if (turn) {
            t.右を向く()
        }
        t.前に進む()
        count++
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2DerivedAllowance: {
    title: '二つの引数から残り回数を計算',
    program: `fun main() {
    val a = Allowance(3, 1)
    a.step()
    a.t.右を向く()
    a.step()
    a.step()
    a.t.左を向く()
    a.t.後に戻る()
}

class Allowance(total: Int, used: Int) {
    val t = Turtle(<0-5>, <0-6>)
    var left = total - used

    fun step() {
        if (left > 0) {
            left--
            t.前に進む()
        }
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2ReplaceField: {
    title: '途中で亀のプロパティを交換',
    program: `fun main() {
    val a = Turtle(<0-3>, <0-5>)
    val b = Turtle(<4-6>, <1-6>)
    val h = Holder(a)
    h.stroke()
    h.t = b
    h.stroke()
    a.左を向く()
    a.前に進む()
    h.stroke()
}

class Holder(initial: Turtle) {
    var t = initial

    fun stroke() {
        t.前に進む()
        t.右を向く()
    }
}`,
    generation: generation.objects,
  },
  kotlinChallengeII2ComposedAction: {
    title: '二つのメンバー関数が同じ数を使う',
    program: `fun main() {
    val p = PairAction()
    p.run()
    p.run()
    p.t.後に戻る()
    p.t.左を向く()
}

class PairAction {
    val t = Turtle(<0-5>, <0-5>)
    var count = 0

    fun run() {
        mark()
        choose()
    }

    fun mark() {
        count++
        t.前に進む()
    }

    fun choose() {
        if (count == 1) {
            t.右を向く()
        } else {
            t.左を向く()
        }
        t.前に進む()
    }
}`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
