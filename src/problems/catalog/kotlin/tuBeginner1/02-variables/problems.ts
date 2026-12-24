import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinSquare2: {
    title: '図形を描こう(1)',
    program: `fun main() {
    val 亀 = Turtle(<0-6>, <0-6>)
    亀.前に進む()
    亀.右を向く()
    亀.前に進む()
    亀.右を向く()
    亀.前に進む()
}`,
  },
  kotlinSquare3: {
    title: '図形を描こう(2)',
    program: `fun main() {
    val 亀 = Turtle(<1-7>, <0-6>)
    亀.前に進む()
    亀.左を向く()
    亀.前に進む()
    亀.左を向く()
    亀.前に進む()
    亀.左を向く()
    亀.前に進む()
}`,
  },
  kotlinSquare4: {
    title: '図形を描こう(3)',
    program: `fun main() {
    val 亀 = Turtle(<0-5>, <0-5>)
    亀.前に進む()
    亀.前に進む()
    亀.右を向く()
    亀.前に進む()
    亀.前に進む()
    亀.右を向く()
    亀.前に進む()
    亀.前に進む()
    亀.右を向く()
    亀.前に進む()
    亀.前に進む()
}`,
  },
  kotlinVariable: {
    title: '変数を使おう(1)',
    program: `fun main() {
    val x = <0-7>
    val 亀 = Turtle(x, <0-6>)
    亀.前に進む()
}`,
  },
  kotlinVariable2: {
    title: '変数を使おう(2)',
    program: `fun main() {
    var a = <1-7>
    a = a - 1
    val 亀 = Turtle(<0-7>, a)
    亀.前に進む()
}`,
  },
  kotlinVariable3: {
    title: '変数を使おう(3)',
    program: `fun main() {
    var x = <0-4>
    x = x + 1
    val y = x + 1
    val 亀 = Turtle(x, y)
    亀.前に進む()
}`,
  },
  kotlinVariable4: {
    title: '変数を使おう(4)',
    program: `fun main() {
    var b = <1-5>
    b = b + 1
    val a = b - 2
    val 亀 = Turtle(a + 1, b)
    亀.前に進む()
}`,
  },
  kotlinVariable5: {
    title: '変数を使おう(5)',
    program: `fun main() {
    var x = <1-7>
    x--
    var y = x * 2
    y /= 3
    val 亀 = Turtle(x + 1, y + 1)
    亀.前に進む()
}`,
  },
  kotlinVariable6: {
    title: '変数を使おう(6)',
    program: `fun main() {
    val a = <1-3>
    val b = a * 2
    val c = b - <1-3>
    val 亀 = Turtle(c, b)
    亀.前に進む()
}`,
  },
  kotlinVariable7: {
    title: '変数を使おう(7)',
    program: `fun main() {
    var x = <0-3>
    val y = (x * 2) + 1
    val z = (y * 2) + (x / 2)
    x = z / 3
    val 亀 = Turtle(x, y)
    亀.前に進む()
}`,
  },
  kotlinVariable8: {
    title: '変数を使おう(8)',
    program: `fun main() {
    var x = <0-3>
    var y = (x * 3) + 2
    val z = (y * 2) - (x * 3)
    x = (z / 4) % 7
    y = (x + y) % 7
    val 亀 = Turtle(x, y)
    亀.後に戻る()
}`,
  },
  kotlinVariable10: {
    title: '変数を使おう(9)',
    program: `fun main() {
    var x = <0-6>
    var y = (x * 5) + 4
    val z = (y * 2) - (x * 3)
    val w = (z + x) % 5
    x = ((z / 6) + w) % 7
    y = ((x * 3) + y) % 7
    val 亀 = Turtle(x, y)
    亀.前に進む()
}`,
  },
  kotlinChallengeI2SnapshotCoordinates: {
    title: '写してから変える座標',
    program: `fun main() {
    var x = <0-5>
    val y = x
    x += <1-3>
    val t = Turtle(x, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.後に戻る()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.variables,
  },
  kotlinChallengeI2CoordinateExchange: {
    title: '座標を入れ替える',
    program: `fun main() {
    var x = <1-4>
    var y = <2-5>
    val saved = x
    x = y
    y = saved
    val t = Turtle(x, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.前に進む()
}`,
    generation: generation.variables,
  },
  kotlinChallengeI2RemainderSplit: {
    title: '商と余りの座標',
    program: `fun main() {
    var total = <3-12>
    val x = total / 3
    total -= x
    val y = total % 3
    val t = Turtle(x, y)
    t.左を向く()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
}`,
    generation: generation.variables,
  },
  kotlinChallengeI2DependencyDiamond: {
    title: '合流する計算',
    program: `fun main() {
    val base = <1-7>
    val left = base + 1
    val right = base * 2
    val x = right - left
    val y = right / base
    val t = Turtle(x, y)
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.後に戻る()
}`,
    generation: generation.variables,
  },
  kotlinChallengeI2DivisionTiming: {
    title: '割る順番',
    program: `fun main() {
    val n = <2-10>
    var x = n / 2
    x += 1
    val y = (n + 1) / 2
    val t = Turtle(x, y)
    t.左を向く()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.後に戻る()
}`,
    generation: generation.variables,
  },
  kotlinChallengeI2CompoundDependency: {
    title: '更新した値を使う',
    program: `fun main() {
    var x = <0-4>
    var y = <5-8>
    x += 2
    y -= x
    x--
    val t = Turtle(x, y)
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
}`,
    generation: generation.variables,
  },
  kotlinChallengeI2RetainedHistory: {
    title: '戻した値と保存した値',
    program: `fun main() {
    var value = <0-3>
    value += 3
    val saved = value
    value -= 3
    val t = Turtle(value, saved)
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
