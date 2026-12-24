import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goStaticMethod2: {
    title: 'パッケージレベルの関数(1)',
    program: `package main

func moveTwoSteps(t *Turtle) {
	t.前に進む()
	t.前に進む()
}

func main() {
	t1 := NewTurtle(<0-3>, <0-4>)
	t2 := NewTurtle(<3-7>, <0-5>)
	moveTwoSteps(t1)
	moveTwoSteps(t2)
	t1.前に進む()
}`,
  },
  goStaticMethod4: {
    title: 'パッケージレベルの関数(2)',
    program: `package main

func drawSquare(t *Turtle, size int) {
	for i := 0; i < 4; i++ {
		drawLine(t, size-1)
		t.右を向く()
	}
}

func drawLine(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}

func main() {
	t1 := NewTurtle(0, 0)
	t2 := NewTurtle(1, 1)
	drawSquare(t1, <3-6>)
	t3 := NewTurtle(2, 2)
	drawSquare(t2, <3-6>)
	drawSquare(t3, <2-5>)
}`,
  },
  goStaticField1: {
    title: 'パッケージレベルの変数(1)',
    program: `package main

var stepCount int

func moveTwoSteps(t *Turtle) {
	t.前に進む()
	stepCount++
	t.前に進む()
	stepCount++
}

func main() {
	t1 := NewTurtle(<0-3>, <0-5>)
	moveTwoSteps(t1)
	t2 := NewTurtle(<3-7>, stepCount)
	moveTwoSteps(t2)
}`,
  },
  goStaticField2: {
    title: 'パッケージレベルの変数(2)',
    program: `package main

var speed = <2-4>

type MyTurtle struct {
	t *Turtle
}

func NewMyTurtle(x, y int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y)}
}

func (m *MyTurtle) MoveForward() {
	for i := 0; i < speed; i++ {
		m.t.前に進む()
	}
}

func main() {
	t1 := NewMyTurtle(<0-3>, 0)
	t1.MoveForward()
	speed = <1-3>
	t2 := NewMyTurtle(<3-7>, 0)
	t1.MoveForward()
	t2.MoveForward()
}`,
  },
  goStaticField4: {
    title: 'パッケージレベルの変数(3)',
    program: `package main

var speed = <1-4>

type AcceleratedTurtle struct {
	t *Turtle
}

func (a *AcceleratedTurtle) DrawLine() {
	for i := 0; i < speed; i++ {
		a.t.前に進む()
	}
	speed++
}

type SquareTurtle struct {
	t *Turtle
}

func (s *SquareTurtle) DrawSquare() {
	for i := 0; i < 4; i++ {
		for j := 0; j < speed; j++ {
			s.t.前に進む()
		}
		s.t.右を向く()
	}
}

func main() {
	t1 := &AcceleratedTurtle{t: NewTurtle(0, 0)}
	t2 := &SquareTurtle{t: NewTurtle(1, 1)}
	t1.DrawLine()
	t2.DrawSquare()
	speed = <1-4>
	t1.DrawLine()
}`,
  },
  goStaticField6: {
    title: 'パッケージレベルの変数(4)',
    program: `package main

var additionalSpeed = 0

type MyTurtle struct {
	turtle *Turtle
	base   int
}

func NewMyTurtle(x, y int) *MyTurtle {
	return &MyTurtle{turtle: NewTurtle(x, y), base: <1-3>}
}

func (m *MyTurtle) MoveForward() {
	for i := 0; i < m.base+additionalSpeed; i++ {
		m.turtle.前に進む()
	}
}

func main() {
	t1 := NewMyTurtle(<0-3>, 0)
	t2 := NewMyTurtle(<3-7>, 0)
	t1.MoveForward()
	t2.MoveForward()
	t1.base++
	additionalSpeed++
	t1.MoveForward()
	t2.MoveForward()
}`,
  },

  goChallengeII4ConstructionTotal: {
    generation: generation.modifiers,
    title: '作った後でパッケージの個数を読む',
    program: `package main

var total = 0

type Shared struct {
	t *Turtle
}

func NewShared(x int) *Shared {
	s := &Shared{t: NewTurtle(x, <0-6>)}
	total++
	return s
}

func (s *Shared) Mark() {
	if total == 2 {
		s.t.右を向く()
	}
	s.t.前に進む()
}

func main() {
	a := NewShared(<0-3>)
	a.Mark()
	b := NewShared(<3-6>)
	a.Mark()
	b.Mark()
	b.t.左を向く()
	b.t.前に進む()
}`,
  },
  goChallengeII4CommonBudget: {
    generation: generation.modifiers,
    title: '二つの値で残りを分ける',
    program: `package main

var left = 3

type Shared struct {
	t *Turtle
}

func NewShared(x int) *Shared {
	s := &Shared{t: NewTurtle(x, <0-6>)}
	s.t.右を向く()
	return s
}

func (s *Shared) Use() {
	if left > 0 {
		s.t.前に進む()
		left--
	}
	s.t.左を向く()
}

func main() {
	a := NewShared(<0-3>)
	b := NewShared(<4-6>)
	a.Use()
	b.Use()
	a.Use()
	b.Use()
}`,
  },
  goChallengeII4DefaultSnapshot: {
    generation: generation.modifiers,
    title: 'パッケージの初期値をコピーした時点',
    program: `package main

var defaultMode = 1

type Shared struct {
	t    *Turtle
	mode int
}

func NewShared(x int) *Shared {
	return &Shared{t: NewTurtle(x, <1-7>), mode: defaultMode}
}

func (s *Shared) Move() {
	if s.mode == 1 {
		s.t.右を向く()
	} else {
		s.t.左を向く()
	}
	s.t.前に進む()
}

func main() {
	a := NewShared(<0-3>)
	defaultMode = 2
	b := NewShared(<5-7>)
	a.Move()
	b.Move()
	a.Move()
}`,
  },
  goChallengeII4ResetShared: {
    generation: generation.modifiers,
    title: '共有のカウンタを関数でリセットする',
    program: `package main

var count = 0

type Shared struct {
	t *Turtle
}

func NewShared(x int) *Shared {
	s := &Shared{t: NewTurtle(x, <0-6>)}
	s.t.右を向く()
	return s
}

func reset() {
	count = 0
}

func (s *Shared) Act() {
	count++
	if count == 1 {
		s.t.左を向く()
	}
	s.t.前に進む()
}

func main() {
	a := NewShared(<0-3>)
	b := NewShared(<3-6>)
	a.Act()
	b.Act()
	reset()
	b.Act()
}`,
  },
  goChallengeII4PairUtility: {
    generation: generation.modifiers,
    title: '二つの亀を関数へ渡す',
    program: `package main

func cross(first, second *Turtle) {
	first.右を向く()
	second.左を向く()
	first.前に進む()
	second.前に進む()
}

func main() {
	a := NewTurtle(<0-5>, <0-2>)
	b := NewTurtle(<1-7>, <3-6>)
	cross(a, b)
	a.前に進む()
	b.後に戻る()
	cross(b, a)
}`,
  },
  goChallengeII4SharedMode: {
    generation: generation.modifiers,
    title: '一方が変えたモードをもう一方で使う',
    program: `package main

var right = true

type Shared struct {
	t *Turtle
}

func NewShared(x int) *Shared {
	s := &Shared{t: NewTurtle(x, <0-6>)}
	s.t.前に進む()
	return s
}

func (s *Shared) Flip() {
	right = !right
}

func (s *Shared) Move() {
	if right {
		s.t.右を向く()
	} else {
		s.t.左を向く()
	}
	s.t.前に進む()
}

func main() {
	a := NewShared(<0-3>)
	b := NewShared(<5-7>)
	a.Move()
	a.Flip()
	b.Move()
	b.Flip()
	a.Move()
}`,
  },
  goChallengeII4LocalAndGlobal: {
    generation: generation.modifiers,
    title: '個別の回数と全体の回数',
    program: `package main

var total = 0

type Shared struct {
	t   *Turtle
	own int
}

func NewShared(x int) *Shared {
	return &Shared{t: NewTurtle(x, <0-6>), own: 0}
}

func (s *Shared) Act() {
	s.own++
	total++
	if s.own == total {
		s.t.右を向く()
	}
	s.t.前に進む()
}

func main() {
	a := NewShared(<0-3>)
	b := NewShared(<5-7>)
	a.Act()
	b.Act()
	a.Act()
}`,
  },
  goChallengeII4OffsetReturn: {
    generation: generation.modifiers,
    title: 'パッケージの差分を使った計算',
    program: `package main

var shift = <0-3>

func position(origin int) int {
	return origin + shift
}

func main() {
	first := position(1)
	a := NewTurtle(first, <0-6>)
	shift = <3-5>
	second := position(1)
	b := NewTurtle(second, <0-6>)
	a.前に進む()
	b.右を向く()
	b.前に進む()
	a.左を向く()
	a.前に進む()
	b.左を向く()
	b.前に進む()
}`,
  },
} satisfies Record<string, Problem>;
