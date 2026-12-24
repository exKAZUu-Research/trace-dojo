import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goSquare1: {
    title: '図形を描こう(1)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-6>, <0-6>)
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
}`,
  },
  goSquare3: {
    title: '図形を描こう(2)',
    program: `package main

func main() {
	亀 := NewTurtle(<1-7>, <0-6>)
	亀.前に進む()
	亀.左を向く()
	亀.前に進む()
	亀.左を向く()
	亀.前に進む()
	亀.左を向く()
	亀.前に進む()
}`,
  },
  goSquare4: {
    title: '図形を描こう(3)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-5>, <0-5>)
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
  goVariable: {
    title: '変数を使おう(1)',
    program: `package main

func main() {
	x := <1-6>
	亀 := NewTurtle(x, <0-6>)
	亀.前に進む()
}`,
  },
  goVariable2: {
    title: '変数を使おう(2)',
    program: `package main

func main() {
	a := <2-7>
	a = a - 1
	亀 := NewTurtle(<0-7>, a)
	亀.前に進む()
}`,
  },
  goVariable3: {
    title: '変数を使おう(3)',
    program: `package main

func main() {
	x := <0-4>
	x = x + 1
	y := x + 1
	亀 := NewTurtle(x, y)
	亀.前に進む()
}`,
  },
  goVariable4: {
    title: '変数を使おう(4)',
    program: `package main

func main() {
	var b int = <1-5>
	b++
	a := b - 2
	亀 := NewTurtle(a+1, b)
	亀.前に進む()
}`,
  },
  goVariable5: {
    title: '変数を使おう(5)',
    program: `package main

func main() {
	x := <1-5>
	x--
	y := x * 2
	y /= 3
	亀 := NewTurtle(x+1, y+1)
	亀.前に進む()
}`,
  },
  goVariable6: {
    title: '変数を使おう(6)',
    program: `package main

func main() {
	a := <1-4>
	var b = a * 2
	c := b - 2
	亀 := NewTurtle(b, c)
	亀.前に進む()
}`,
  },
  goVariable7: {
    title: '変数を使おう(7)',
    program: `package main

func main() {
	x := <0-3>
	y := (x * 2) + 1
	z := (y * 2) + (x / 2)
	x = z / 3
	亀 := NewTurtle(x, y)
	亀.前に進む()
}`,
  },
  goVariable8: {
    title: '変数を使おう(8)',
    program: `package main

func main() {
	x := <0-3>
	y := (x * 3) + 2
	z := (y * 2) - (x * 3)
	x = (z / 4) % 7
	y = (x + y) % 7
	亀 := NewTurtle(x, y)
	亀.後に戻る()
}`,
  },
  goVariable9: {
    title: '変数を使おう(9)',
    program: `package main

func main() {
	x := <0-3>
	y := (x * 4) + 3
	z := (y * 3) - (x * 2)
	x = ((z / 5) + x) % 7
	y = ((x * 2) + y) % 7
	亀 := NewTurtle(x, y)
	亀.前に進む()
}`,
  },
  goVariable10: {
    title: '変数を使おう(10)',
    program: `package main

func main() {
	x := <0-3>
	y := (x * 5) + 4
	z := (y * 2) - (x * 3)
	w := (z + x) % 5
	x = ((z / 6) + w) % 7
	y = ((x * 3) + y) % 7
	亀 := NewTurtle(x, y)
	亀.前に進む()
}`,
  },
  goChallengeI2SnapshotCoordinates: {
    title: '写してから変える座標',
    program: `package main

func main() {
	x := <0-4>
	y := x
	x += 2
	t := NewTurtle(x, y)
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.後に戻る()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.variables,
  },
  goChallengeI2CoordinateExchange: {
    title: '座標を入れ替える',
    program: `package main

func main() {
	x := <0-3>
	y := <3-6>
	x, y = y, x
	t := NewTurtle(x, y)
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.前に進む()
}`,
    generation: generation.variables,
  },
  goChallengeI2OverwrittenCandidate: {
    title: '残された候補',
    program: `package main

func main() {
	candidate := <2-5>
	saved := candidate + 1
	candidate *= 2
	candidate = saved - 2
	t := NewTurtle(candidate, saved)
	t.右を向く()
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.variables,
  },
  goChallengeI2RemainderSplit: {
    title: '商と余りの座標',
    program: `package main

func main() {
	total := <9-15>
	x := total / 3
	y := total % 3
	total -= x
	t := NewTurtle(x, y)
	t.左を向く()
	t.前に進む()
	t.右を向く()
	t.前に進む()
	t.前に進む()
}`,
    generation: generation.variables,
  },
  goChallengeI2ConstructionSnapshot: {
    title: '作った後の座標',
    program: `package main

func main() {
	x := <1-4>
	y := <0-3>
	t := NewTurtle(x, y)
	x += 2
	y = x
	t.前に進む()
	t.右を向く()
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.variables,
  },
  goChallengeI2DependencyDiamond: {
    title: '合流する計算',
    program: `package main

func main() {
	base := <2-5>
	left := base + 1
	right := base * 2
	x := right - left
	y := right / base
	t := NewTurtle(x, y)
	t.前に進む()
	t.右を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.variables,
  },
  goChallengeI2SequentialAssignment: {
    title: '順に代入する座標',
    program: `package main

func main() {
	x := <0-4>
	y := <2-6>
	x = y - 1
	y = x + 1
	t := NewTurtle(x, y)
	t.右を向く()
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.左を向く()
}`,
    generation: generation.variables,
  },
  goChallengeI2DivisionTiming: {
    title: '割る順番',
    program: `package main

func main() {
	n := <3-9>
	x := n / 2
	x += 1
	y := (n + 1) / 2
	t := NewTurtle(x, y)
	t.左を向く()
	t.前に進む()
	t.右を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.variables,
  },
  goChallengeI2CompoundDependency: {
    title: '更新した値を使う',
    program: `package main

func main() {
	x := <0-3>
	y := <5-7>
	x += 2
	y -= x
	x--
	t := NewTurtle(x, y)
	t.前に進む()
	t.右を向く()
	t.前に進む()
	t.前に進む()
}`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
