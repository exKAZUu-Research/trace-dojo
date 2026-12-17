import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goMultiObject1: {
    title: 'ポインタを使おう(1)',
    program: `package main

func main() {
	t1 := NewTurtle(<1-4>, 1)
	t2 := NewTurtle(4, <2-5>)
	t1.前に進む()
	t1.右を向く()
	t2.前に進む()
	t2.左を向く()
}`,
  },
  goMultiObject3: {
    title: 'ポインタを使おう(2)',
    program: `package main

func main() {
	t1 := NewTurtle(<0-3>, 1)
	t2 := NewTurtle(<4-7>, 5)
	t3 := t1

	t1.右を向く()
	t1.前に進む()

	t3.前に進む()
	t3.左を向く()

	t2.左を向く()
	t2.前に進む()
	t2.前に進む()
}`,
  },
  goMultiObject4: {
    title: 'ポインタを使おう(3)',
    program: `package main

func main() {
	t1 := NewTurtle(<2-5>, 0)
	t2 := NewTurtle(<2-5>, 6)

	t2.右を向く()
	t2.右を向く()

	for i := 0; i < 5; i++ {
		t1.前に進む()
		t2.前に進む()
		if i%2 == 0 {
			t1.左を向く()
			t2.左を向く()
		} else {
			t1.右を向く()
			t2.右を向く()
		}
	}
}`,
  },
  goMultiObject5: {
    title: 'ポインタを使おう(4)',
    program: `package main

func main() {
	t1 := NewTurtle(4, 2)
	t2 := NewTurtle(4, 3)
	t3 := NewTurtle(<1-4>, 2)
	t4 := NewTurtle(0, 3)
	t5 := NewTurtle(6, 5)

	t2.前に進む()
	t3.前に進む()
	t4.前に進む()
	t5.前に進む()

	for t1.前に進めるか() {
		for t1.前に進めるか() {
			t1.前に進む()
		}
		t1.左を向く()
	}
}`,
  },
  goMultiObject6: {
    title: 'ポインタを使おう(5)',
    program: `package main

func main() {
	turtles := make([]*Turtle, 3)
	for i := 0; i < len(turtles); i++ {
		turtles[i] = NewTurtle(<0-2>+i*2, 0)
	}

	for i := 0; i < <2-4>; i++ {
		for j := 0; j < len(turtles); j++ {
			N歩前に進める(turtles[j], j)
		}
	}
}

func N歩前に進める(t *Turtle, n int) { // atomic
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}`,
  },
  goGarbageCollection1: {
    title: 'ガベージコレクション(1)',
    program: `package main

func main() {
	t1 := NewTurtle(<1-4>, 1)
	t1.前に進む()
	t1.右を向く()
	t2 := NewTurtle(<2-5>, 4)
	t2.前に進む()
	// どの変数からも指されなくなった亀は、盤面から消えることとする。
	t2 = t1
	t2.前に進む()
}`,
  },
  goGarbageCollection2: {
    title: 'ガベージコレクション(2)',
    program: `package main

func main() {
	t1 := NewTurtle(<1-4>, 1)
	t2 := NewTurtle(3, 3)
	t3 := NewTurtle(5, <4-6>)

	t1.前に進む()
	t2.前に進む()
	t3.前に進む()

	// どの変数からも指されなくなった亀は、盤面から消えることとする。
	t2 = t1
	t3 = t2

	t3.前に進む()
	t2.前に進む()
	t1.前に進む()
}`,
  },
  goGarbageCollection3: {
    title: 'ガベージコレクション(3)',
    program: `package main

func main() {
	turtles := []*Turtle{NewTurtle(2, 3), NewTurtle(3, 4)}

	for i := 0; i < len(turtles); i++ {
		N回右を向く(turtles[i], i)
	}
	for i := 0; i < len(turtles); i++ {
		N回前に進む(turtles[i], 3)
	}

	// どこからも指されなくなった亀は、盤面から消えることとする。
	turtles[0] = NewTurtle(<4-7>, 3)
	turtles[1] = NewTurtle(3, <0-3>)

	for i := 0; i < len(turtles); i++ {
		N回左を向く(turtles[i], i)
	}
	for i := 0; i < len(turtles); i++ {
		N回前に進む(turtles[i], 3)
	}
}

func N回前に進む(t *Turtle, n int) { // atomic
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}

func N回右を向く(t *Turtle, n int) { // atomic
	for i := 0; i < n; i++ {
		t.右を向く()
	}
}

func N回左を向く(t *Turtle, n int) { // atomic
	for i := 0; i < n; i++ {
		t.左を向く()
	}
}`,
  },
  goGarbageCollection4: {
    title: 'ガベージコレクション(4)',
    program: `package main

func main() {
	turtles := make([]*Turtle, <4-6>)
	for i := 0; i < len(turtles); i++ {
		turtles[i] = NewTurtle(i+<0-2>, 0)
	}

	for i := 0; i < len(turtles)-1; i++ {
		// どこからも指されなくなった亀は、盤面から消えることとする。
		turtles[i] = nil

		for _, t := range turtles {
			if t != nil {
				t.前に進む()
			}
		}
	}
}`,
  },
  goGarbageCollection5: {
    title: 'ガベージコレクション(5)',
    program: `package main

func main() {
	t := NewTurtle(3, 3)
	線を描く(<0-2>, 1, 1, 5)
	線を描く(1, 5, 2, <3-6>)
	t.前に進む()
}

func 線を描く(x, y, dir, length int) {
	t := NewTurtle(x, y)
	for i := 0; i < dir; i++ {
		t.右を向く()
	}
	for i := 0; i < length-1; i++ {
		t.前に進む()
	}
	// 線を描く() が終わると変数 t はなくなり、亀も消えることとする。
}`,
  },
  goGarbageCollection6: {
    title: 'ガベージコレクション(6)',
    program: `package main

func main() {
	正方形を描く(0, 0, 6)
	正方形を描く(<1-4>, 3, 3)
	t := NewTurtle(3, 3)
	t.前に進む()
}

func 正方形を描く(x, y, size int) {
	線を描く(x, y, 0, size)
	線を描く(x, y+size, 1, size)
	線を描く(x+size, y+size, 2, size)
	線を描く(x+size, y, 3, size)
}

func 線を描く(x, y, dir, length int) {
	t := NewTurtle(x, y)
	for i := 0; i < dir; i++ {
		t.右を向く()
	}
	for i := 0; i < length-1; i++ {
		t.前に進む()
	}
	// 線を描く() が終わると変数 t はなくなり、亀も消えることとする。
}`,
  },
  goChallengeII1SharedHeading: {
    title: '同じ亀を指す二つの変数',
    program: `package main

func main() {
	first := NewTurtle(<1-3>, 2)
	alias := first
	other := NewTurtle(5, <1-4>)
	first.前に進む()
	alias.右を向く()
	first.前に進む()
	other.左を向く()
	other.前に進む()
	alias.後に戻る()
	first.左を向く()
	alias.前に進む()
	other.後に戻る()
}`,
    generation: generation.arrays,
  },
  goChallengeII1SwapHandles: {
    title: '多重代入で入れ替えた後の進路',
    program: `package main

func main() {
	left := NewTurtle(<1-3>, 2)
	right := NewTurtle(5, <1-4>)
	left.右を向く()
	right.左を向く()
	left, right = right, left
	left.前に進む()
	right.後に戻る()
	left.右を向く()
	right.左を向く()
	left.前に進む()
	right.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeII1RowAlias: {
    title: 'スライスの中の亀と別名',
    program: `package main

func main() {
	a := NewTurtle(<1-3>, 2)
	b := NewTurtle(5, <1-4>)
	pair := []*Turtle{a, b}
	selected := pair[1]
	selected.左を向く()
	pair[1].前に進む()
	pair[0].前に進む()
	selected.右を向く()
	pair[1].前に進む()
	a.右を向く()
	a.前に進む()
	b.後に戻る()
}`,
    generation: generation.arrays,
  },
  goChallengeII1ReplaceSlot: {
    title: '入れ替えた要素と残った別名',
    program: `package main

func main() {
	old := NewTurtle(<1-3>, 2)
	replacement := NewTurtle(5, <1-4>)
	slots := []*Turtle{old, replacement}
	held := slots[0]
	slots[0] = replacement
	held.前に進む()
	slots[0].左を向く()
	slots[0].前に進む()
	held.右を向く()
	old.前に進む()
	replacement.右を向く()
	slots[1].前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeII1DetachAlias: {
    title: '別名の付け替え',
    program: `package main

func main() {
	first := NewTurtle(<1-3>, 2)
	second := NewTurtle(5, <1-4>)
	active := first
	active.前に進む()
	active.右を向く()
	active = second
	active.左を向く()
	active.前に進む()
	first.後に戻る()
	second.右を向く()
	active.前に進む()
	first.左を向く()
}`,
    generation: generation.arrays,
  },
  goChallengeII1BlockedLane: {
    title: '隣の亀が動くと通れる',
    program: `package main

func main() {
	x := <2-5>
	walker := NewTurtle(x, 2)
	blocker := NewTurtle(x, 3)
	if walker.前に進めるか() {
		walker.前に進む()
	}
	blocker.右を向く()
	blocker.前に進む()
	if walker.前に進めるか() {
		walker.前に進む()
	}
	walker.左を向く()
	walker.前に進む()
	blocker.左を向く()
	blocker.前に進む()
	walker.右を向く()
	walker.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeII1RepeatedEntry: {
    title: '同じ亀が二つの要素にある',
    program: `package main

func main() {
	shared := NewTurtle(<1-3>, 2)
	separate := NewTurtle(5, <1-4>)
	turns := []*Turtle{shared, shared, separate}
	turns[0].右を向く()
	turns[1].右を向く()
	shared.前に進む()
	turns[2].左を向く()
	separate.前に進む()
	turns[0].左を向く()
	shared.前に進む()
	separate.右を向く()
	separate.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeII1PassReference: {
    title: '関数へ渡した亀',
    program: `package main

func main() {
	a := NewTurtle(<1-3>, 2)
	b := NewTurtle(5, <1-4>)
	draw(a)
	b.左を向く()
	draw(b)
	a.後に戻る()
	b.右を向く()
	a.左を向く()
	a.前に進む()
}

func draw(t *Turtle) {
	t.前に進む()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeII1KeepOriginal: {
    title: '元のポインタを残して新しい亀へ',
    program: `package main

func main() {
	current := NewTurtle(<1-3>, 2)
	original := current
	current.前に進む()
	current = NewTurtle(5, <1-4>)
	current.左を向く()
	current.前に進む()
	original.右を向く()
	original.前に進む()
	current.右を向く()
	current.前に進む()
	original.左を向く()
	original.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeII1ParameterRebind: {
    title: '引数の付け替えは呼び出し元へ戻らない',
    program: `package main

func main() {
	a := NewTurtle(<1-3>, 2)
	b := NewTurtle(5, <1-4>)
	shift(a, b)
	a.前に進む()
	b.後に戻る()
	a.右を向く()
	a.前に進む()
	b.左を向く()
	b.前に進む()
}

func shift(selected, other *Turtle) {
	selected.右を向く()
	selected = other
	selected.左を向く()
	selected.前に進む()
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
