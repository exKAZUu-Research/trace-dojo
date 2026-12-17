import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goInheritance1: {
    title: '構造体の埋め込み(1)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) DrawLine() {
	m.t.前に進む()
	m.t.前に進む()
}

type CurveTurtle struct {
	MyTurtle
}

func (c *CurveTurtle) DrawCurve() {
	c.DrawLine()
	c.t.右を向く()
	c.DrawLine()
}

func main() {
	t := &CurveTurtle{MyTurtle{t: NewTurtle(<0-5>, <0-5>)}}
	t.DrawCurve()
}`,
  },
  goInheritance3: {
    title: '構造体の埋め込み(2)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func NewMyTurtle(x, y int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y)}
}

func (m *MyTurtle) DrawLine() {
	m.t.前に進む()
	m.t.前に進む()
}

type CurveTurtle struct {
	*MyTurtle
}

func NewCurveTurtle(p int) *CurveTurtle {
	return &CurveTurtle{NewMyTurtle(p+1, p+<1-4>)}
}

func (c *CurveTurtle) DrawCurve() {
	c.DrawLine()
	c.t.右を向く()
	c.DrawLine()
}

func main() {
	t := NewCurveTurtle(<0-2>)
	t.DrawCurve()
	t.DrawLine()
}`,
  },
  goInheritance4: {
    title: '構造体の埋め込み(3)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) DrawLine() {
	m.t.前に進む()
	m.t.前に進む()
}

type CurveTurtle struct {
	MyTurtle
}

func (c *CurveTurtle) DrawCurve() {
	c.DrawLine()
	c.t.右を向く()
	c.DrawLine()
}

type SquareTurtle struct {
	CurveTurtle
}

func (s *SquareTurtle) DrawSquare() {
	s.DrawCurve()
	s.t.右を向く()
	s.DrawCurve()
}

func main() {
	t := &SquareTurtle{CurveTurtle{MyTurtle{t: NewTurtle(<0-3>, <0-3>)}}}
	t.DrawSquare()
}`,
  },
  goOverride1: {
    title: '同名のメソッド(1)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) DrawLine(n int) {
	for i := 0; i < n; i++ {
		m.t.前に進む()
	}
}

func (m *MyTurtle) Length() int {
	return 2
}

type FastTurtle struct {
	MyTurtle
}

func (f *FastTurtle) Length() int {
	return <3-6>
}

func main() {
	t := &FastTurtle{MyTurtle{t: NewTurtle(<0-7>, <0-2>)}}
	t.DrawLine(t.Length())
}`,
  },
  goOverride2: {
    title: '同名のメソッド(2)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) DrawLine(n int) {
	for i := 0; i < n; i++ {
		m.t.前に進む()
	}
}

func (m *MyTurtle) Length() int {
	return <1-3>
}

type FastTurtle struct {
	MyTurtle
}

func (f *FastTurtle) Length() int {
	// 埋め込んだ MyTurtle の Length を呼ぶ。
	return f.MyTurtle.Length() + 1
}

type SuperFastTurtle struct {
	FastTurtle
}

func (s *SuperFastTurtle) Length() int {
	// 埋め込んだ FastTurtle の Length を呼ぶ。
	return s.FastTurtle.Length() + 1
}

func main() {
	t := &SuperFastTurtle{FastTurtle{MyTurtle{t: NewTurtle(<0-7>, <0-3>)}}}
	t.DrawLine(t.Length())
}`,
  },
  goOverride3: {
    title: '同名のメソッド(3)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) Draw() {
	for i := 0; i < m.Length(); i++ {
		m.t.前に進む()
	}
}

func (m *MyTurtle) Length() int {
	return <1-4>
}

type FastCurveTurtle struct {
	MyTurtle
}

func (f *FastCurveTurtle) Draw() {
	// 埋め込んだ MyTurtle の Draw を呼ぶ。
	f.MyTurtle.Draw()
	f.t.右を向く()
	// 埋め込んだ MyTurtle の Draw を呼ぶ。
	f.MyTurtle.Draw()
}

func (f *FastCurveTurtle) Length() int {
	return f.MyTurtle.Length() + 1
}

func main() {
	t := &FastCurveTurtle{MyTurtle{t: NewTurtle(<0-4>, <0-4>)}}
	t.Draw()
}`,
  },
  goPolymorphism1: {
    title: 'インタフェース(1)',
    program: `package main

type Liner interface {
	DrawLine()
}

type MyTurtle struct {
	t *Turtle
}

func NewMyTurtle(x, y int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y)}
}

func (m *MyTurtle) DrawLine() {
	for i := 0; i < 2; i++ {
		m.t.前に進む()
	}
}

type FastTurtle struct {
	t *Turtle
}

func NewFastTurtle(x, y int) *FastTurtle {
	return &FastTurtle{t: NewTurtle(x, y)}
}

func (f *FastTurtle) DrawLine() {
	for i := 0; i < 3; i++ {
		f.t.前に進む()
	}
}

func main() {
	ts := []Liner{NewMyTurtle(<0-3>, <0-5>), NewFastTurtle(<3-7>, <0-4>)}
	for _, l := range ts {
		l.DrawLine()
	}
}`,
  },
  goPolymorphism2: {
    title: 'インタフェース(2)',
    program: `package main

type Drawer interface {
	Draw()
}

type MyTurtle struct {
	t *Turtle
}

func NewMyTurtle(x, y int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y)}
}

func (m *MyTurtle) Draw() {
	for i := 0; i < 2; i++ {
		m.t.前に進む()
	}
}

type FastTurtle struct {
	*MyTurtle
}

func (f *FastTurtle) Draw() {
	for i := 0; i < 3; i++ {
		f.t.前に進む()
	}
}

type CurveTurtle struct {
	*MyTurtle
}

func (c *CurveTurtle) Draw() {
	// 埋め込んだ MyTurtle の Draw を呼ぶ。
	c.MyTurtle.Draw()
	c.t.右を向く()
	// 埋め込んだ MyTurtle の Draw を呼ぶ。
	c.MyTurtle.Draw()
}

func main() {
	ts := []Drawer{&FastTurtle{NewMyTurtle(<4-7>, <0-4>)}, &CurveTurtle{NewMyTurtle(<0-2>, <0-5>)}}
	for _, d := range ts {
		d.Draw()
	}
}`,
  },
  goPolymorphism3: {
    title: 'インタフェース(3)',
    program: `package main

type Drawer interface {
	Draw()
	Turn()
}

type MyTurtle struct {
	t *Turtle
}

func NewMyTurtle(x, y int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y)}
}

func (m *MyTurtle) Draw() {
	for i := 0; i < 2; i++ {
		m.t.前に進む()
	}
}

func (m *MyTurtle) Turn() {
	m.t.右を向く()
}

type FastTurtle struct {
	*MyTurtle
}

func (f *FastTurtle) Draw() {
	for i := 0; i < 3; i++ {
		f.t.前に進む()
	}
}

type CurveTurtle struct {
	*MyTurtle
}

func (c *CurveTurtle) Draw() {
	// 埋め込んだ MyTurtle の Draw を呼ぶ。
	c.MyTurtle.Draw()
	c.t.右を向く()
	// 埋め込んだ MyTurtle の Draw を呼ぶ。
	c.MyTurtle.Draw()
}

func main() {
	ts := []Drawer{
		NewMyTurtle(0, <0-2>),
		&FastTurtle{NewMyTurtle(3, 0)},
		&CurveTurtle{NewMyTurtle(<0-4>, 4)},
	}
	for _, d := range ts {
		d.Draw()
		d.Turn()
		d.Draw()
	}
}`,
  },

  goChallengeII5ProtectedCounter: {
    generation: generation.modifiers,
    title: '埋め込んだ型の状態を外側の型から変える',
    program: `package main

type Base struct {
	t     *Turtle
	count int
}

func NewBase() *Base {
	return &Base{t: NewTurtle(<0-6>, <0-6>), count: 0}
}

func (b *Base) Act() {
	b.count++
	if b.count > 2 {
		b.t.右を向く()
	}
	b.t.前に進む()
}

type Booster struct {
	*Base
}

func (b *Booster) Boost() {
	b.count += 2
}

func main() {
	b := &Booster{NewBase()}
	b.Act()
	b.Boost()
	b.Act()
	b.Act()
}`,
  },
  goChallengeII5ReverseOrder: {
    generation: generation.modifiers,
    title: '移動と回転の順を同名のメソッドで変える',
    program: `package main

type Actor interface {
	Act()
}

type Base struct {
	t *Turtle
}

func NewBase(x, y int) *Base {
	return &Base{t: NewTurtle(x, y)}
}

func (b *Base) Act() {
	b.t.右を向く()
	b.t.前に進む()
}

type Reverse struct {
	*Base
}

func (r *Reverse) Act() {
	r.t.前に進む()
	r.t.右を向く()
}

func main() {
	var a Actor = NewBase(<0-3>, <1-7>)
	var b Actor = &Reverse{NewBase(<4-6>, <0-6>)}
	a.Act()
	b.Act()
	a.Act()
	b.Act()
}`,
  },
  goChallengeII5SuperSuffix: {
    generation: generation.modifiers,
    title: '埋め込んだ型の動作に後の動きを足す',
    program: `package main

type Base struct {
	t *Turtle
}

func NewBase() *Base {
	return &Base{t: NewTurtle(<0-6>, <0-5>)}
}

func (b *Base) Act() {
	b.t.前に進む()
	b.t.右を向く()
	b.t.前に進む()
}

type Returner struct {
	*Base
}

func (r *Returner) Act() {
	r.Base.Act()
	r.t.後に戻る()
}

func main() {
	a := &Returner{NewBase()}
	a.Act()
	a.t.左を向く()
	a.Act()
	a.t.前に進む()
}`,
  },
  goChallengeII5ConstructorTransform: {
    generation: generation.modifiers,
    title: '埋め込む値へ渡す値を変える',
    program: `package main

type Base struct {
	t    *Turtle
	mode int
}

func NewBase(value int) *Base {
	return &Base{t: NewTurtle(<0-6>, <0-5>), mode: value}
}

func (b *Base) Act() {
	if b.mode == 2 {
		b.t.右を向く()
	}
	b.t.前に進む()
	b.mode--
}

type Shifted struct {
	*Base
}

func NewShifted(value int) *Shifted {
	s := &Shifted{NewBase(value + 1)}
	s.mode++
	return s
}

func main() {
	a := NewShifted(1)
	a.Act()
	a.Act()
	a.t.左を向く()
	a.Act()
}`,
  },
  goChallengeII5ReboundBase: {
    generation: generation.modifiers,
    title: '同じインタフェースの変数で異なる型を呼ぶ',
    program: `package main

type Actor interface {
	Act()
}

type Base struct {
	t *Turtle
}

type Left struct {
	Base
}

func (l *Left) Act() {
	l.t.左を向く()
	l.t.前に進む()
}

type Right struct {
	Base
}

func (r *Right) Act() {
	r.t.前に進む()
	r.t.右を向く()
}

func main() {
	a := &Left{Base{t: NewTurtle(<1-4>, <1-7>)}}
	b := &Right{Base{t: NewTurtle(<4-6>, <0-6>)}}
	var selected Actor = a
	selected.Act()
	selected = b
	selected.Act()
	selected = a
	selected.Act()
	b.Act()
}`,
  },
  goChallengeII5SuperChain: {
    generation: generation.modifiers,
    title: '三段の埋め込みで同名のメソッドをたどる',
    program: `package main

type Base struct {
	t *Turtle
}

func (b *Base) Act() {
	b.t.前に進む()
	b.t.右を向く()
}

type Middle struct {
	Base
}

func (m *Middle) Act() {
	m.Base.Act()
	m.t.前に進む()
}

type Last struct {
	Middle
}

func (l *Last) Act() {
	l.Middle.Act()
	l.t.左を向く()
}

func main() {
	a := &Last{Middle{Base{t: NewTurtle(<0-5>, <0-6>)}}}
	a.Act()
	a.t.右を向く()
	a.Act()
	a.t.後に戻る()
}`,
  },
  goChallengeII5StateOverride: {
    generation: generation.modifiers,
    title: '状態によって埋め込んだ型の動作を選ぶ',
    program: `package main

type Base struct {
	t     *Turtle
	count int
}

func (b *Base) Act() {
	b.t.前に進む()
}

type Alternating struct {
	Base
}

func (a *Alternating) Act() {
	a.count++
	if a.count%2 == 1 {
		a.Base.Act()
	} else {
		a.t.右を向く()
		a.t.前に進む()
	}
}

func main() {
	a := &Alternating{Base{t: NewTurtle(<0-5>, <0-6>), count: 0}}
	a.Act()
	a.Act()
	a.Act()
	a.Act()
}`,
  },
} satisfies Record<string, Problem>;
