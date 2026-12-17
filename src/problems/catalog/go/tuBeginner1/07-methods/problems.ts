import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goMethod1: {
    title: '関数を使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-5>)
	二歩前に進める(t)
	t.右を向く()
	三歩前に進める(t)
}

func 二歩前に進める(t *Turtle) {
	t.前に進む()
	t.前に進む()
}

func 三歩前に進める(t *Turtle) {
	t.前に進む()
	t.前に進む()
	t.前に進む()
}`,
  },
  goMethod3: {
    title: '関数を使おう(2)',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-3>)
	N歩前に進める(t, <3-5>)
	t.右を向く()
	N歩前に進める(t, 2)
}

func N歩前に進める(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}`,
  },
  goMethod4: {
    title: '関数を使おう(3)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, <0-5>)
	二歩前に進める(t)
	t.右を向く()
	四歩前に進める(t)
}

func 二歩前に進める(t *Turtle) {
	t.前に進む()
	t.前に進む()
}

func 四歩前に進める(t *Turtle) {
	二歩前に進める(t)
	二歩前に進める(t)
}`,
  },
  goMethod5: {
    title: '関数を使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, <0-3>)
	長方形を描く(t, <2-4>, 2)
	t.後に戻る()
	長方形を描く(t, 1, <2-4>)
}

func 長方形を描く(t *Turtle, w, h int) {
	for i := 0; i < h; i++ {
		t.前に進む()
	}
	t.右を向く()
	for i := 0; i < w; i++ {
		t.前に進む()
	}
	t.右を向く()
}`,
  },
  goReturn1: {
    title: 'return文を使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-7>, 0)
	x := 二倍する(<1-4>)
	N歩前に進める(t, x)
}

func N歩前に進める(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}

func 二倍する(a int) int {
	return a * 2
}`,
  },
  goReturn2: {
    title: 'return文を使おう(2)',
    program: `package main

func main() {
	t := NewTurtle(0, <0-3>)
	x := 二倍する(<1-3>)
	N歩前に進める(t, x)
	t.右を向く()
	x = 二倍する(x - 1)
	N歩前に進める(t, x)
}

func N歩前に進める(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}

func 二倍する(a int) int {
	return a * 2
}`,
  },
  goReturn3: {
    title: 'return文を使おう(3)',
    program: `package main

func main() {
	t := NewTurtle(<0-7>, 0)
	N歩前に進める(t, 加算する(1, <0-3>))
	N歩前に進める(t, 加算する(1, 2))
}

func N歩前に進める(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}

func 加算する(a int, b int) int {
	return a + b
}`,
  },
  goReturn4: {
    title: 'return文を使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, <0-3>)
	for i := 0; i < <3-5>; i++ {
		if 偶数か(i) {
			t.右を向く()
			二歩前に進める(t)
		} else {
			二歩前に進める(t)
			t.右を向く()
			t.右を向く()
		}
	}
}

func 二歩前に進める(t *Turtle) {
	t.前に進む()
	t.前に進む()
}

func 偶数か(a int) bool {
	return a%2 == 0
}`,
  },
  goMultipleReturn: {
    title: 'return文を使おう(5)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, 0)
	q, r := 商と余りを求める(<7-12>, 3)
	N歩前に進める(t, q)
	t.右を向く()
	N歩前に進める(t, r)
}

func N歩前に進める(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}

func 商と余りを求める(a int, b int) (int, int) {
	return a / b, a % b
}`,
  },
  goChallengeI7ValueSnapshot: {
    title: '引数に渡した値',
    program: `package main

func main() {
	t := NewTurtle(<0-6>, 1)
	n := <1-3>
	advance(t, n)
	for i := 0; i < n; i++ {
		t.前に進む()
	}
	t.右を向く()
	t.前に進む()
}

func advance(t *Turtle, n int) {
	n++
	for j := 0; j < n; j++ {
		t.前に進む()
	}
}`,
    generation: generation.methods,
  },
  goChallengeI7ObjectMutation: {
    title: '関数に渡した亀の状態',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 2)
	corner(t)
	t.前に進む()
	corner(t)
	t.後に戻る()
}

func corner(t *Turtle) {
	t.前に進む()
	t.右を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.methods,
  },
  goChallengeI7ReturnedBudget: {
    title: '返された残り',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, 1)
	remaining := consume(t, <3-5>)
	t.右を向く()
	for i := 0; i < remaining; i++ {
		t.前に進む()
	}
}

func consume(t *Turtle, budget int) int {
	t.前に進む()
	budget--
	return budget
}`,
    generation: generation.methods,
  },
  goChallengeI7EarlyReturnGuard: {
    title: 'すぐ戻る呼び出し',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, 2)
	guarded(t, 0)
	t.右を向く()
	guarded(t, 1)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}

func guarded(t *Turtle, enabled int) {
	if enabled == 0 {
		return
	}
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.methods,
  },
  goChallengeI7ArgumentOrder: {
    title: '二つの引数の順番',
    program: `package main

func main() {
	x := difference(<4-7>, 2)
	y := difference(x, 1)
	t := NewTurtle(x, y)
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.右を向く()
	t.前に進む()
}

func difference(left int, right int) int {
	result := left - right
	return result
}`,
    generation: generation.methods,
  },
  goChallengeI7NestedComposition: {
    title: '戻り値を次の呼び出しへ',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 1)
	travel(t, <2-5>)
	t.右を向く()
	t.前に進む()
	t.左を向く()
	t.前に進む()
}

func travel(t *Turtle, request int) {
	count := reduce(request)
	for i := 0; i < count; i++ {
		t.前に進む()
	}
}

func reduce(n int) int {
	return n - 1
}`,
    generation: generation.methods,
  },
  goChallengeI7ReturnSkipsSuffix: {
    title: '途中で戻る関数',
    program: `package main

func main() {
	t := NewTurtle(<1-6>, 2)
	visit(t, 1)
	t.右を向く()
	visit(t, 2)
	t.前に進む()
	t.左を向く()
}

func visit(t *Turtle, n int) {
	t.前に進む()
	if n == 1 {
		return
	}
	t.左を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.methods,
  },
  goChallengeI7LocalShadow: {
    title: '同じ名前の別の変数',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 1)
	count := <1-3>
	localWalk(t)
	t.右を向く()
	for i := 0; i < count; i++ {
		t.前に進む()
	}
}

func localWalk(t *Turtle) {
	count := 2
	for j := 0; j < count; j++ {
		t.前に進む()
	}
	count = 0
}`,
    generation: generation.methods,
  },
  goChallengeI7PredicateAction: {
    title: '判定を返す関数',
    program: `package main

func main() {
	t := NewTurtle(<1-5>, 2)
	for i := 1; i < 4; i++ {
		turn := reaches(i, <1-4>)
		if turn {
			t.右を向く()
		} else {
			t.前に進む()
		}
	}
	t.後に戻る()
}

func reaches(value int, target int) bool {
	return value == target
}`,
    generation: generation.methods,
  },
  goChallengeI7CarriedReturn: {
    title: '戻り値をもう一度渡す',
    program: `package main

func main() {
	t := NewTurtle(<1-7>, 1)
	count := next(<0-3>)
	count = next(count)
	for i := 0; i < count; i++ {
		t.前に進む()
	}
	t.左を向く()
	t.前に進む()
}

func next(n int) int {
	result := n + 1
	return result
}`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
