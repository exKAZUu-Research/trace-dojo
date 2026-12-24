import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goPackage1: {
    title: '標準パッケージ(1)',
    program: `package main

import "strings"

func main() {
	t := NewTurtle(<0-4>, <0-4>)
	// strings.Repeat(s, n) は、s を n 回つなげた文字列を返す。
	path := strings.Repeat("fr", <1-3>)
	// strings.Count(s, sub) は、s の中に sub がいくつあるかを返す。
	for i := 0; i < strings.Count(path, "f"); i++ {
		t.前に進む()
	}
	t.右を向く()
	for i := 0; i < strings.Count(path, "r"); i++ {
		t.前に進む()
	}
}`,
  },
  goPackage2: {
    title: '標準パッケージ(2)',
    program: `package main

import "strings"

func main() {
	t := NewTurtle(<0-5>, <0-3>)
	// strings.Split(s, sep) は、s を sep で区切った文字列のスライスを返す。
	commands := strings.Split("f r f l f r f l f f", " ")
	for _, c := range commands {
		switch c {
		case "f":
			t.前に進む()
		case "r":
			t.右を向く()
		case "l":
			t.左を向く()
		}
	}
}`,
  },
  goPackage3: {
    title: '標準パッケージ(3)',
    program: `package main

import (
	"strconv"
	"strings"
)

// 自分で定義した関数。名前は同じでも strings.Repeat とは別のもの。
func Repeat(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}

func main() {
	t := NewTurtle(<0-3>, <0-3>)
	// strconv.Atoi(s) は、文字列 s を整数にした値と、エラーを返す。
	n, err := strconv.Atoi("<2-4>")
	if err == nil {
		Repeat(t, n)
	}
	t.右を向く()
	Repeat(t, len(strings.Repeat("ab", <1-3>)))
}`,
  },
  goOverload1: {
    title: '可変長引数(1)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

// lengths には、渡した数だけの int がスライスとして入る。
func (m *MyTurtle) drawLines(lengths ...int) {
	for _, n := range lengths {
		for i := 0; i < n; i++ {
			m.t.前に進む()
		}
		m.t.右を向く()
	}
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-5>, <0-3>)}
	m.drawLines(<2-4>, 2)
	m.drawLines(1)
}`,
  },
  goOverload2: {
    title: '可変長引数(2)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) operate(commands ...string) {
	for _, c := range commands {
		if c == "up" {
			m.t.前に進む()
		} else if c == "right" {
			m.t.右を向く()
			m.t.前に進む()
			m.t.左を向く()
		}
	}
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-5>, <0-4>)}
	m.operate("up", "right")
	m.operate()
	route := []string{"right", "up"}
	// スライスの後ろに ... を付けると、そのスライスを可変長引数として渡せる。
	m.operate(route...)
}`,
  },
  goOverload3: {
    title: '可変長引数(3)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawLine(steps int) {
	for i := 0; i < steps; i++ {
		m.t.前に進む()
	}
}

// 1つ目の引数は必ず渡し、2つ目からは何個でも渡せる。
func largest(first int, rest ...int) int {
	result := first
	for _, n := range rest {
		if n > result {
			result = n
		}
	}
	return result
}

func main() {
	m := &MyTurtle{t: NewTurtle(<1-4>, <0-4>)}
	m.drawLine(largest(1, <2-4>))
	m.t.右を向く()
	m.drawLine(largest(<2-4>))
	m.t.右を向く()
	m.drawLine(largest(2, 1))
	m.t.右を向く()
	m.drawLine(largest(1, 3, 2))
	m.t.右を向く()
}`,
  },
  goOverload4: {
    title: '可変長引数(4)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

// dx は省略できる。渡したときだけ横にも動く。
func (m *MyTurtle) move(dy int, dx ...int) {
	m.step(dy)
	for _, d := range dx {
		m.t.右を向く()
		m.step(d)
		m.t.左を向く()
	}
}

func (m *MyTurtle) step(n int) {
	for n > 0 {
		n--
		m.t.前に進む()
	}
	for n < 0 {
		n++
		m.t.後に戻る()
	}
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-4>, <0-4>)}
	m.move(2)
	m.move(1, 3)
	m.move(-3)
	m.move(<1-3>, -3)
	m.move(-1)
}`,
  },
  goOverloadAndOverride1: {
    title: '関数値(1)',
    program: `package main

func forward(t *Turtle) {
	t.前に進む()
}

func turnRight(t *Turtle) {
	t.右を向く()
}

// action には、*Turtle を受け取る関数を値として渡せる。
func repeat(t *Turtle, n int, action func(*Turtle)) {
	for i := 0; i < n; i++ {
		action(t)
	}
}

func main() {
	t := NewTurtle(<0-4>, <0-3>)
	repeat(t, <2-4>, forward)
	repeat(t, 1, turnRight)
	repeat(t, 3, forward)
	repeat(t, 3, turnRight)
	repeat(t, 1, forward)
}`,
  },
  goOverloadAndOverride2: {
    title: '関数値(2)',
    program: `package main

type MyTurtle struct {
	t    *Turtle
	draw func(*Turtle)
}

func drawTwo(t *Turtle) {
	t.前に進む()
	t.前に進む()
}

func drawThree(t *Turtle) {
	for i := 0; i < 3; i++ {
		t.前に進む()
	}
}

func main() {
	m2 := MyTurtle{t: NewTurtle(<0-3>, 0), draw: drawThree}
	m2.draw(m2.t)
	m3 := MyTurtle{t: NewTurtle(<3-5>, 2), draw: drawTwo}
	m3.draw(m3.t)
	for _, m := range []MyTurtle{m2, m3} {
		m.t.右を向く()
		m.draw(m.t)
	}
}`,
  },
  goOverloadAndOverride3: {
    title: '関数値(3)',
    program: `package main

func forward(t *Turtle) {
	t.前に進む()
}

// 受け取った関数を n 回呼ぶ、新しい関数を返す。
func times(n int, action func(*Turtle)) func(*Turtle) {
	return func(t *Turtle) {
		for i := 0; i < n; i++ {
			action(t)
		}
	}
}

func main() {
	t := NewTurtle(<0-3>, <2-5>)
	double := times(2, forward)
	double(t)
	t.右を向く()
	times(<1-3>, double)(t)
	turnLeft := func(t *Turtle) {
		t.左を向く()
	}
	times(3, turnLeft)(t)
	times(2, double)(t)
}`,
  },
  goChallengeII6StoredDefault: {
    title: '引数がなければフィールドの値を使う',
    program: `package main

type Dial struct {
	t      *Turtle
	amount int
}

func (d *Dial) act(values ...int) {
	value := d.amount
	for _, v := range values {
		value = v
	}
	if value > 0 {
		d.t.前に進む()
	}
	d.t.右を向く()
}

func main() {
	d := &Dial{t: NewTurtle(<1-7>, <0-6>), amount: 1}
	d.act()
	d.amount = 0
	d.act()
	d.act(1)
	d.amount = 2
	d.act()
}`,
    generation: generation.modifiers,
  },
  goChallengeII6OneAndTwoFields: {
    title: '引数の数で更新するフィールドを変える',
    program: `package main

type Dial struct {
	t     *Turtle
	left  int
	right int
}

func (d *Dial) change(first int, rest ...int) {
	d.left = first
	for _, v := range rest {
		d.right = v
	}
}

func (d *Dial) move() {
	if d.left > d.right {
		d.t.右を向く()
	} else {
		d.t.左を向く()
	}
	d.t.前に進む()
}

func main() {
	d := &Dial{t: NewTurtle(<0-6>, <0-6>)}
	d.change(2, 1)
	d.move()
	d.change(0)
	d.move()
	d.change(1, 2)
	d.move()
}`,
    generation: generation.modifiers,
  },
  goChallengeII6SeveralTurtles: {
    title: '可変長引数で複数の亀を受け取る',
    program: `package main

func turnAndStep(turtles ...*Turtle) {
	for _, t := range turtles {
		t.右を向く()
		t.前に進む()
	}
}

func main() {
	a := NewTurtle(<0-3>, <4-7>)
	b := NewTurtle(<0-3>, <1-3>)
	turnAndStep(a)
	turnAndStep(a, b)
	a.後に戻る()
	turnAndStep(b)
}`,
    generation: generation.modifiers,
  },
  goChallengeII6MethodValue: {
    title: '亀のメソッドを関数値として渡す',
    program: `package main

func act(value int, action func()) {
	if value == 1 {
		action()
	}
	action()
}

func main() {
	a := NewTurtle(<0-2>, <3-5>)
	b := NewTurtle(<0-5>, <0-3>)
	act(1, a.前に進む)
	act(0, b.右を向く)
	act(1, b.前に進む)
	a.右を向く()
	act(0, a.前に進む)
}`,
    generation: generation.modifiers,
  },
  goChallengeII6TextAndCount: {
    title: '数にできない命令を見分ける',
    program: `package main

import (
	"strconv"
	"strings"
)

type Walker struct {
	t     *Turtle
	route string
}

func (w *Walker) walk() {
	for _, step := range strings.Fields(w.route) {
		n, err := strconv.Atoi(step)
		if err != nil {
			w.t.右を向く()
			continue
		}
		for i := 0; i < n; i++ {
			w.t.前に進む()
		}
	}
}

func main() {
	w := &Walker{t: NewTurtle(<0-5>, <0-4>), route: "<1-3> r <1-3>"}
	w.walk()
}`,
    generation: generation.modifiers,
  },
  goChallengeII6CountingClosure: {
    title: '呼ぶたびに数が増える関数',
    program: `package main

func counter() func() int {
	n := 0
	return func() int {
		n++
		return n
	}
}

func main() {
	t := NewTurtle(<0-5>, <2-6>)
	next := counter()
	for i := 0; i < <2-4>; i++ {
		steps := next()
		for j := 0; j < steps; j++ {
			t.前に進む()
		}
		t.右を向く()
	}
}`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
