import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinTwoDimensionalArray1: {
    title: '二次元配列(1)',
    program: `fun main() {
    val arr = arrayOf(
        intArrayOf(0, 3), intArrayOf(1, 1), intArrayOf(0, 2),
        intArrayOf(2, 3), intArrayOf(0, 1),
    )
    val t = Turtle(<0-5>, <0-4>)
    for (i in 0 until arr.size) {
        val c = arr[i][1]
        when (arr[i][0]) {
            0 -> {
                for (j in 0 until c) {
                    t.前に進む()
                }
            }
            1 -> {
                for (j in 0 until c) {
                    t.右を向く()
                }
            }
            2 -> {
                for (j in 0 until c) {
                    t.左を向く()
                }
            }
        }
    }
}`,
  },
  kotlinTwoDimensionalArray2: {
    title: '二次元配列(2)',
    program: `fun main() {
    val arr = arrayOf(
        intArrayOf(0, 3), intArrayOf(1), intArrayOf(0, 2),
        intArrayOf(2), intArrayOf(0, 1),
    )
    val t = Turtle(<0-5>, <0-3>)
    for (i in 0 until arr.size) {
        when (arr[i][0]) {
            0 -> {
                val c = arr[i][1]
                for (j in 0 until c) {
                    t.前に進む()
                }
            }
            1 -> t.右を向く()
            2 -> t.左を向く()
        }
    }
}`,
  },
  kotlinTwoDimensionalArray3: {
    title: '二次元配列(3)',
    program: `private const val FORWARD = 0
private const val TURN_RIGHT = 1
private const val TURN_LEFT = 2

fun main() {
    val arr = arrayOf(
        intArrayOf(FORWARD, 3),
        intArrayOf(TURN_RIGHT),
        intArrayOf(FORWARD, 2),
        intArrayOf(TURN_LEFT),
        intArrayOf(FORWARD, 1),
    )

    val t = Turtle(<0-5>, <0-3>)
    for (i in 0 until arr.size) {
        moveTurtle(t, arr[i])
    }
}

private fun moveTurtle(t: Turtle, command: IntArray) {
    when (command[0]) {
        FORWARD -> {
            val steps = command[1]
            for (j in 0 until steps) {
                t.前に進む()
            }
        }
        TURN_RIGHT -> t.右を向く()
        TURN_LEFT -> t.左を向く()
    }
}`,
  },
  kotlinTwoDimensionalArray4: {
    title: '二次元配列(4)',
    program: `private const val FORWARD = 0
private const val TURN_RIGHT = 1
private const val TURN_LEFT = 2
private const val PUT_TURTLE = 3

fun main() {
    val arr = arrayOf(
        intArrayOf(PUT_TURTLE, <0-5>, <0-3>),
        intArrayOf(FORWARD, 3),
        intArrayOf(TURN_RIGHT),
        intArrayOf(FORWARD, 2),
        intArrayOf(TURN_LEFT),
        intArrayOf(FORWARD, 1),
    )

    lateinit var turtle: Turtle
    for (i in 0 until arr.size) {
        val command = arr[i][0]
        when (command) {
            PUT_TURTLE -> turtle = Turtle(arr[i][1], arr[i][2])
            FORWARD -> {
                val steps = arr[i][1]
                for (j in 0 until steps) {
                    turtle.前に進む()
                }
            }
            TURN_RIGHT -> turtle.右を向く()
            TURN_LEFT -> turtle.左を向く()
        }
    }
}`,
  },
  kotlinTwoDimensionalArray5: {
    title: '二次元配列(5)',
    program: `private const val FORWARD = 0
private const val TURN_RIGHT = 1
private const val TURN_LEFT = 2
private const val PUT_TURTLE = 3

fun main() {
    val arr = arrayOf(
        intArrayOf(PUT_TURTLE, <0-3>, <2-5>),
        intArrayOf(TURN_RIGHT),
        intArrayOf(FORWARD, 4),
        intArrayOf(PUT_TURTLE, <2-7>, 0),
        intArrayOf(FORWARD, 3),
        intArrayOf(TURN_LEFT),
        intArrayOf(FORWARD, 2),
    )

    lateinit var turtle: Turtle
    for (i in 0 until arr.size) {
        val command = arr[i][0]
        when (command) {
            // turtle変数が上書きされた場合、元々参照されていた亀は消えるものとする。
            PUT_TURTLE -> turtle = Turtle(arr[i][1], arr[i][2])
            FORWARD -> {
                val steps = arr[i][1]
                for (j in 0 until steps) {
                    turtle.前に進む()
                }
            }
            TURN_RIGHT -> turtle.右を向く()
            TURN_LEFT -> turtle.左を向く()
        }
    }
}`,
  },
  kotlinTwoDimensionalArray6: {
    title: '二次元配列(6)',
    program: `private const val FORWARD = 0
private const val TURN_RIGHT = 1
private const val TURN_LEFT = 2

fun main() {
    val commands = listOf(
        listOf(FORWARD, FORWARD, FORWARD, FORWARD),
        listOf(FORWARD, FORWARD, TURN_RIGHT, FORWARD, FORWARD),
        listOf(TURN_LEFT, FORWARD, TURN_RIGHT, FORWARD),
    )

    val turtles = arrayOf(Turtle(0, <0-3>), Turtle(1, <0-2>), Turtle(2, <4-6>))

    for (nthTurtle in 0 until commands.size) {
        for (i in 0 until commands[nthTurtle].size) {
            val command = commands[nthTurtle][i]
            when (command) {
                FORWARD -> turtles[nthTurtle].前に進む()
                TURN_RIGHT -> turtles[nthTurtle].右を向く()
                TURN_LEFT -> turtles[nthTurtle].左を向く()
            }
        }
    }
}`,
  },
  kotlinThreeDimensionalArray1: {
    title: '三次元配列(1)',
    program: `fun main() {
    val a = arrayOf(
        arrayOf(intArrayOf(<0-4>, <0-2>), intArrayOf(1, 1), intArrayOf(0, 3)),
        arrayOf(intArrayOf(<4-7>, 2), intArrayOf(2, 1), intArrayOf(0, 4)),
    )
    val turtles = arrayOf(Turtle(a[0][0][0], a[0][0][1]), Turtle(a[1][0][0], a[1][0][1]))
    for (i in 0 until a.size) {
        for (j in 1 until a[i].size) {
            val c = a[i][j][1]
            when (a[i][j][0]) {
                0 -> {
                    for (k in 0 until c) {
                        turtles[i].前に進む()
                    }
                }
                1 -> {
                    for (k in 0 until c) {
                        turtles[i].右を向く()
                    }
                }
                2 -> {
                    for (k in 0 until c) {
                        turtles[i].左を向く()
                    }
                }
            }
        }
    }
}`,
  },
  kotlinThreeDimensionalArray3: {
    title: '三次元配列(2)',
    program: `private const val FORWARD = 0
private const val TURN_RIGHT = 1
private const val TURN_LEFT = 2

fun main() {
    val arr = arrayOf(
        arrayOf(intArrayOf(<0-4>, <0-2>), intArrayOf(FORWARD, FORWARD, TURN_RIGHT, FORWARD)),
        arrayOf(intArrayOf(<2-7>, 4), intArrayOf(TURN_LEFT, FORWARD, FORWARD)),
    )
    val turtles = arrayOf(Turtle(arr[0][0][0], arr[0][0][1]), Turtle(arr[1][0][0], arr[1][0][1]))
    for (i in 0 until arr.size) {
        for (j in 0 until arr[i][1].size) {
            val command = arr[i][1][j]
            when (command) {
                FORWARD -> turtles[i].前に進む()
                TURN_RIGHT -> turtles[i].右を向く()
                TURN_LEFT -> turtles[i].左を向く()
            }
        }
    }
}`,
  },
  kotlinChallengeII8SelectedRowSum: {
    title: '選んだ行の合計',
    program: `fun main() {
    val grid = arrayOf(intArrayOf(1, 2), intArrayOf(<1-4>, 2))
    var sum = 0
    for (j in 0 until grid[1].size) {
        sum += grid[1][j]
    }
    val t = Turtle(sum, 1)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8ColumnSum: {
    title: '列ごとの合計',
    program: `fun main() {
    val grid = arrayOf(intArrayOf(1, <1-4>), intArrayOf(3, 1))
    var sum = 0
    for (i in 0 until grid.size) {
        sum += grid[i][1]
    }
    val t = Turtle(sum, 2)
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8DiagonalComparison: {
    title: '対角の要素の比較',
    program: `fun main() {
    val grid = arrayOf(intArrayOf(1, <0-5>), intArrayOf(<1-5>, 4))
    val x = grid[0][1]
    val y = grid[1][0]
    val t = Turtle(x, y)
    if (grid[0][0] < grid[1][1]) {
        t.右を向く()
    } else {
        t.左を向く()
    }
    t.前に進む()
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8RaggedRows: {
    title: '長さの違う行',
    program: `fun main() {
    val rows = arrayOf(intArrayOf(<1-4>), intArrayOf(1, 2))
    var total = 0
    for (i in 0 until rows.size) {
        for (j in 0 until rows[i].size) {
            total += rows[i][j]
        }
    }
    val t = Turtle(total, 1)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8MatrixDependency: {
    title: '書き換えた要素を使う',
    program: `fun main() {
    val grid = arrayOf(intArrayOf(<1-4>, <0-3>), intArrayOf(5, 1))
    grid[1][0] = grid[0][1] + 2
    val x = grid[1][0]
    val y = grid[0][0] + 1
    val t = Turtle(x, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.後に戻る()
    t.右を向く()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8AliasedRow: {
    title: '行を指す別の変数',
    program: `fun main() {
    val grid = arrayOf(intArrayOf(1, <1-4>), intArrayOf(3, <1-4>))
    val row = grid[0]
    row[0] = row[1] + 1
    val x = grid[0][0]
    val y = grid[1][1]
    val t = Turtle(x, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.前に進む()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8LayerSelection: {
    title: '三次元配列の層を選ぶ',
    program: `fun main() {
    val layers = arrayOf(arrayOf(intArrayOf(1, 2)), arrayOf(intArrayOf(<1-5>, <0-5>)))
    var layer = 0
    layer++
    val x = layers[layer][0][0]
    val y = layers[layer][0][1]
    val t = Turtle(x, y)
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.左を向く()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8CrossLayerSum: {
    title: '層をまたぐ計算',
    program: `fun main() {
    val layers = arrayOf(arrayOf(intArrayOf(<0-3>, <1-4>)), arrayOf(intArrayOf(2, 1)))
    val x = layers[0][0][0] + layers[1][0][0]
    val y = layers[0][0][1] - layers[1][0][1]
    val t = Turtle(x, y)
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.後に戻る()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8ReplaceNestedRow: {
    title: '層の中の行の置き換え',
    program: `fun main() {
    val layers = arrayOf(arrayOf(intArrayOf(1, <0-5>)), arrayOf(intArrayOf(<1-6>, 1)))
    val saved = layers[0][0]
    layers[0][0] = layers[1][0]
    val x = layers[0][0][0]
    val y = saved[1]
    val t = Turtle(x, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.後に戻る()
}`,
    generation: generation.exceptions,
  },
  kotlinChallengeII8RaggedVolume: {
    title: '三重の繰り返しで合計する',
    program: `fun main() {
    val layers = arrayOf(arrayOf(intArrayOf(1), intArrayOf(1)), arrayOf(intArrayOf(<1-4>)))
    var total = 0
    for (i in 0 until layers.size) {
        for (j in 0 until layers[i].size) {
            for (k in 0 until layers[i][j].size) {
                total += layers[i][j][k]
            }
        }
    }
    val t = Turtle(total, 1)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
