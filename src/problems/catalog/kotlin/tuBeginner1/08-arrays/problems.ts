import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinArray1: {
    title: '配列を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-2>)
    val arr = intArrayOf(2, <1-3>, <1-3>)
    for (i in 0 until arr.size) {
        N歩前に進める(t, arr[i])
        t.右を向く()
    }
}

fun N歩前に進める(t: Turtle, n: Int) {
    for (i in 0 until n) {
        t.前に進む()
    }
}`,
  },
  kotlinArray3: {
    title: '配列を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-3>)
    val arr = intArrayOf(0, 1, 0, 2, 0)
    for (i in 0 until arr.size) {
        when (arr[i]) {
            0 -> t.前に進む()
            1 -> t.右を向く()
            2 -> t.左を向く()
        }
    }
}`,
  },
  kotlinArray4: {
    title: '配列を使おう(3)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-3>)
    val arr = intArrayOf(0, 1, 0, 2, 0)
    for (cmd in arr) {
        when (cmd) {
            0 -> t.前に進む()
            1 -> t.右を向く()
            2 -> t.左を向く()
        }
    }
}`,
  },
  kotlinArray5: {
    title: '配列を使おう(4)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-3>)
    val arr = intArrayOf(0, 1, 0, 2, 0, 3, 0)
    var steps = 1
    for (cmd in arr) {
        when (cmd) {
            0 -> {
                for (i in 0 until steps) {
                    t.前に進む()
                }
            }
            1 -> t.右を向く()
            2 -> t.左を向く()
            3 -> steps++
        }
    }
}`,
  },
  kotlinString1: {
    title: '文字列を使おう(1)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-3>)
    val s = "frflf"
    for (i in 0 until s.length) {
        when (s[i]) {
            'f' -> t.前に進む()
            'r' -> t.右を向く()
            'l' -> t.左を向く()
        }
    }
}`,
  },
  kotlinString2: {
    title: '文字列を使おう(2)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-3>)
    val s = "ffbrfl"
    for (i in 0 until s.length) {
        when (s[i]) {
            'f' -> t.前に進む()
            'r' -> t.右を向く()
            'l' -> t.左を向く()
            'b' -> t.後に戻る()
        }
    }
}`,
  },
  kotlinString3: {
    title: '文字列を使おう(3)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-3>)
    val cmds = listOf("f", "r", "f", "l", "f")
    for (cmd in cmds) {
        when (cmd) {
            "f" -> t.前に進む()
            "r" -> t.右を向く()
            "l" -> t.左を向く()
        }
    }
}`,
  },
  kotlinString4: {
    title: '文字列を使おう(4)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-3>)
    val cmds = arrayOf("ri", "aa", "fo")
    for (cmd in cmds) {
        t.前に進む()
        parse(t, cmd)
    }
}

fun parse(t: Turtle, c: String) {
    if (c == "fo")
        t.前に進む()
    else if (c == "ri")
        t.右を向く()
}`,
  },
  kotlinString5: {
    title: '文字列を使おう(5)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-3>)
    val cmds = listOf("ri", "add", "fo", "add", "le", "fo", "fo")
    var x = 0
    for (cmd in cmds) {
        parse(t, cmd, x)
        if (cmd == "add") {
            x++
        }
    }
}

fun parse(t: Turtle, c: String, x: Int) {
    if (c == "fo")
        N歩前に進める(t, x)
    else if (c == "ri")
        t.右を向く()
    else if (c == "le")
        t.左を向く()
}

fun N歩前に進める(t: Turtle, n: Int) {
    for (i in 0 until n) {
        t.前に進む()
    }
}`,
  },
  kotlinChallengeI8ReverseArray: {
    title: '後ろから読む配列',
    program: `fun main() {
    val values = intArrayOf(1, 2, 3)
    var x = 0
    for (i in values.size - 1 downTo 1) {
        x = values[i] - x
    }
    val t = Turtle(x + <2-5>, <0-5>)
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8MutateBeforeRead: {
    title: '書き換えてから読むリスト',
    program: `fun main() {
    val values = mutableListOf(1, <1-3>)
    values[0] = values[1] + 1
    var total = 0
    for (i in 0 until values.size) {
        total += values[i]
    }
    val t = Turtle(total, <0-5>)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8AdjacentComparison: {
    title: 'リストの隣の値を比べる',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-3>)
    val values = listOf(1, 3, 2)
    for (i in 0 until values.size - 1) {
        if (values[i] < values[i + 1]) {
            t.右を向く()
        }
        t.前に進む()
    }
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8FirstMatch: {
    title: '最初の一致を探す',
    program: `fun main() {
    val values = intArrayOf(2, 4, 4)
    var found = 0
    for (i in 0 until values.size) {
        if (values[i] == 4) {
            found = i
            break
        }
    }
    val t = Turtle(found, <0-5>)
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8CopiedElement: {
    title: '追加した要素を書き換える',
    program: `fun main() {
    val values = mutableListOf(<1-5>, 3)
    values.add(values[0])
    values[2]++
    val x = values[0]
    val y = values[2]
    val t = Turtle(x, y)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.後に戻る()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8CharacterCount: {
    title: '文字を数える',
    program: `fun main() {
    val text = "aba"
    var count = 0
    for (i in 0 until text.length) {
        if (text[i] == 'a') {
            count++
        }
    }
    val t = Turtle(count, <0-5>)
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8ReverseCharacters: {
    title: '文字列を逆に読む',
    program: `fun main() {
    val t = Turtle(<1-5>, <0-5>)
    val text = "oxo"
    for (i in text.length - 1 downTo 0) {
        if (text[i] == 'x') {
            t.左を向く()
        } else {
            t.前に進む()
        }
    }
    t.後に戻る()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8StringEquality: {
    title: '文字列テンプレートの一致',
    program: `fun main() {
    val positions = intArrayOf(1, <3-6>)
    var index = 0
    val label = "index=\${index}"
    if (label == "index=0") {
        index = 1
    }
    val t = Turtle(positions[index], <0-4>)
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8WordLengths: {
    title: '単語の長さの合計',
    program: `fun main() {
    val words = listOf("go", "up")
    var total = 0
    for (i in 0 until words.size) {
        total += words[i].length
    }
    val t = Turtle(total, <0-5>)
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
  kotlinChallengeI8DelimiterStop: {
    title: '区切りで止める',
    program: `fun main() {
    val text = "ab|c"
    var count = 0
    for (i in 0 until text.length) {
        if (text[i] == '|') {
            break
        }
        count++
    }
    val t = Turtle(count, <0-5>)
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
