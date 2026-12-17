import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goMakeClass1: {
    title: '構造体を作ろう(1)',
    program: `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func main() {
	t := &MyTurtle{t: NewTurtle(<0-5>, <0-3>), speed: <2-4>}
	t.moveForward()
	t.speed = 1
	t.moveForward()
}

func (m *MyTurtle) moveForward() {
	for i := 0; i < m.speed; i++ {
		m.t.前に進む()
	}
}`,
  },
  goMakeClass3: {
    title: '構造体を作ろう(2)',
    program: `package main

type MyTurtle struct {
	t    *Turtle
	size int
}

func main() {
	t := &MyTurtle{t: NewTurtle(<0-4>, <0-4>), size: <2-4>}
	t.drawSquare()
	t.size = 4
	t.drawSquare()
}

func (m *MyTurtle) drawSquare() {
	for i := 0; i < m.size*4; i++ {
		if i%m.size == m.size-1 {
			m.t.右を向く()
		} else {
			m.t.前に進む()
		}
	}
}`,
  },
  goMakeClass4: {
    title: '構造体を作ろう(3)',
    program: `package main

type MyTurtle struct {
	fast  *Turtle
	slow  *Turtle
	speed int
}

func main() {
	t := &MyTurtle{fast: NewTurtle(<0-3>, <0-3>), slow: NewTurtle(5, <0-5>), speed: 2}
	t.moveForward()
	t.speed = 1
	t.turnRight()
	t.moveForward()
}

func (m *MyTurtle) moveForward() {
	for i := 0; i < m.speed; i++ {
		m.fast.前に進む()
		m.fast.前に進む()
		m.slow.前に進む()
	}
}

func (m *MyTurtle) turnRight() {
	m.fast.右を向く()
	m.slow.右を向く()
}`,
  },
  goMakeClass5: {
    title: '構造体を作ろう(4)',
    program: `package main

type MyTurtle struct {
	t         *Turtle
	operation string
}

func main() {
	t := &MyTurtle{t: NewTurtle(<0-3>, <0-3>), operation: "FFRFF"}
	t.operate()
	t.operation = "LFFRFF"
	t.operate()
}

func (m *MyTurtle) operate() {
	for i := 0; i < len(m.operation); i++ {
		switch m.operation[i : i+1] {
		case "F":
			m.t.前に進む()
		case "R":
			m.t.右を向く()
		case "L":
			m.t.左を向く()
		}
	}
}`,
  },
  goMakeClass6: {
    title: '構造体を作ろう(5)',
    program: `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func main() {
	t := &MyTurtle{t: NewTurtle(<0-5>, <0-2>), speed: <0-2>}
	t.turnRight()
	t.moveForward()
	t.turnLeft()
	t.moveForward()
	t.moveForward()
}

func (m *MyTurtle) moveForward() {
	for i := 0; i < m.speed; i++ {
		m.t.前に進む()
	}
	m.speed++
}

func (m *MyTurtle) turnRight() {
	m.t.右を向く()
}

func (m *MyTurtle) turnLeft() {
	m.t.左を向く()
}`,
  },
  goConstructor1: {
    title: 'コンストラクタ関数(1)',
    program: `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func main() {
	t := NewMyTurtle(<0-7>, <0-3>, <2-4>)
	t.moveForward()
	t.speed = 1
	t.moveForward()
}

func NewMyTurtle(x, y, speed int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y), speed: speed}
}

func (m *MyTurtle) moveForward() {
	for i := 0; i < m.speed; i++ {
		m.t.前に進む()
	}
}`,
  },
  goConstructor3: {
    title: 'コンストラクタ関数(2)',
    program: `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func main() {
	t := NewMyTurtle(<2-4>)
	t.moveForward()
	t.turnRight()
	t.moveForward()
	t.moveForward()
	t.turnLeft()
}

func NewMyTurtle(speed int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(<0-2>, <0-3>), speed: speed}
}

func (m *MyTurtle) moveForward() {
	for i := 0; i < m.speed; i++ {
		m.t.前に進む()
	}
	m.speed--
}

func (m *MyTurtle) turnRight() {
	m.t.右を向く()
}

func (m *MyTurtle) turnLeft() {
	m.t.左を向く()
}`,
  },
  goConstructor4: {
    title: 'コンストラクタ関数(3)',
    program: `package main

type TurtleMover struct {
	t *Turtle
}

func main() {
	t1 := NewTurtle(<2-5>, 4)
	t2 := NewTurtle(0, <0-3>)
	mover := NewTurtleMover(t1)
	mover.moveSquare(3)
	mover.t = NewTurtle(3, <0-2>)
	mover.moveSquare(3)
	mover.t = t2 // どこからも指されなくなった亀は、盤面から消えることとする。
	mover.moveSquare(2)
}

func NewTurtleMover(t *Turtle) *TurtleMover {
	return &TurtleMover{t: t}
}

func (m *TurtleMover) moveSquare(size int) {
	for i := 0; i < size*4; i++ {
		if i%size == size-1 {
			m.t.右を向く()
		} else {
			m.t.前に進む()
		}
	}
}`,
  },
  goChallengeII2ConsumeMoves: {
    title: '残り回数を使うたびに減らす',
    program: `package main

type Budget struct {
	t         *Turtle
	remaining int
}

func main() {
	b := NewBudget(2)
	b.use()
	b.t.右を向く()
	b.use()
	b.use()
	b.t.左を向く()
	b.t.後に戻る()
}

func NewBudget(amount int) *Budget {
	return &Budget{t: NewTurtle(<1-4>, <1-4>), remaining: amount}
}

func (b *Budget) use() {
	if b.remaining > 0 {
		b.t.前に進む()
		b.remaining--
	}
}`,
    generation: generation.objects,
  },
  goChallengeII2OrientedStart: {
    title: 'コンストラクタ関数の中の動作',
    program: `package main

type Compass struct {
	t *Turtle
}

func main() {
	c := NewCompass(<1-4>, <1-4>)
	c.advance()
	c.t.左を向く()
	c.advance()
	c.t.後に戻る()
	c.advance()
}

func NewCompass(x, y int) *Compass {
	c := &Compass{t: NewTurtle(x, y)}
	c.t.右を向く()
	c.t.前に進む()
	return c
}

func (c *Compass) advance() {
	c.t.前に進む()
	c.t.左を向く()
}`,
    generation: generation.objects,
  },
  goChallengeII2IndependentCounters: {
    title: 'それぞれが持つ呼び出し回数',
    program: `package main

type Counter struct {
	t     *Turtle
	count int
}

func main() {
	a := NewCounter(<0-2>)
	b := NewCounter(<4-7>)
	a.tick()
	b.tick()
	a.tick()
	a.tick()
	b.t.右を向く()
}

func NewCounter(x int) *Counter {
	return &Counter{t: NewTurtle(x, 2), count: 0}
}

func (c *Counter) tick() {
	c.count++
	if c.count == 2 {
		c.t.右を向く()
	}
	c.t.前に進む()
}`,
    generation: generation.objects,
  },
  goChallengeII2FieldParameter: {
    title: '引数とフィールドに同じ名前',
    program: `package main

type Memory struct {
	t    *Turtle
	size int
}

func main() {
	m := NewMemory(<0-2>)
	m.store(2)
	m.t.右を向く()
	m.store(0)
	m.t.左を向く()
	m.store(1)
	m.t.後に戻る()
}

func NewMemory(size int) *Memory {
	return &Memory{t: NewTurtle(<1-4>, 2), size: size}
}

func (m *Memory) store(size int) {
	size += m.size
	m.size = size - 1
	if size > 1 {
		m.t.前に進む()
	}
}`,
    generation: generation.objects,
  },
  goChallengeII2StoredPartner: {
    title: '渡された亀をフィールドに保存',
    program: `package main

type Partner struct {
	partner *Turtle
}

func main() {
	t := NewTurtle(<1-4>, <1-3>)
	p := NewPartner(t)
	t.前に進む()
	p.corner()
	t.後に戻る()
	p.corner()
	t.左を向く()
	t.前に進む()
}

func NewPartner(source *Turtle) *Partner {
	return &Partner{partner: source}
}

func (p *Partner) corner() {
	p.partner.右を向く()
	p.partner.前に進む()
	p.partner.左を向く()
}`,
    generation: generation.objects,
  },
  goChallengeII2DelayedRequest: {
    title: '前の要求を次の呼び出しで使う',
    program: `package main

type Delayed struct {
	t        *Turtle
	previous int
}

func main() {
	d := NewDelayed()
	d.request(<1-3>)
	d.t.右を向く()
	d.request(0)
	d.t.右を向く()
	d.request(2)
	d.request(0)
	d.t.左を向く()
	d.t.前に進む()
}

func NewDelayed() *Delayed {
	return &Delayed{t: NewTurtle(<1-4>, 3), previous: 0}
}

func (d *Delayed) request(next int) {
	if d.previous > 0 {
		d.t.前に進む()
	}
	d.previous = next
}`,
    generation: generation.objects,
  },
  goChallengeII2PairedFields: {
    title: 'boolのフィールドで変わる動作',
    program: `package main

type Signal struct {
	t     *Turtle
	turn  bool
	count int
}

func main() {
	signal := NewSignal()
	signal.act()
	signal.turn = true
	signal.act()
	signal.turn = false
	signal.act()
	signal.t.後に戻る()
}

func NewSignal() *Signal {
	return &Signal{t: NewTurtle(<1-4>, <1-3>), turn: false, count: 0}
}

func (s *Signal) act() {
	if s.turn {
		s.t.右を向く()
	}
	s.t.前に進む()
	s.count++
}`,
    generation: generation.objects,
  },
  goChallengeII2DerivedAllowance: {
    title: '二つの引数から残り回数を計算',
    program: `package main

type Allowance struct {
	t    *Turtle
	left int
}

func main() {
	a := NewAllowance(3, 1)
	a.step()
	a.t.右を向く()
	a.step()
	a.step()
	a.t.左を向く()
	a.t.後に戻る()
}

func NewAllowance(total, used int) *Allowance {
	return &Allowance{t: NewTurtle(<1-4>, <1-4>), left: total - used}
}

func (a *Allowance) step() {
	if a.left > 0 {
		a.left--
		a.t.前に進む()
	}
}`,
    generation: generation.objects,
  },
  goChallengeII2ReplaceField: {
    title: '途中で亀のフィールドを交換',
    program: `package main

type Holder struct {
	t *Turtle
}

func main() {
	a := NewTurtle(<1-3>, 2)
	b := NewTurtle(5, <1-4>)
	h := NewHolder(a)
	h.stroke()
	h.t = b
	h.stroke()
	a.左を向く()
	a.前に進む()
	h.stroke()
}

func NewHolder(initial *Turtle) *Holder {
	return &Holder{t: initial}
}

func (h *Holder) stroke() {
	h.t.前に進む()
	h.t.右を向く()
}`,
    generation: generation.objects,
  },
  goChallengeII2ComposedAction: {
    title: '二つのメソッドが同じ数を使う',
    program: `package main

type PairAction struct {
	t     *Turtle
	count int
}

func main() {
	p := NewPairAction()
	p.run()
	p.run()
	p.t.後に戻る()
	p.t.左を向く()
}

func NewPairAction() *PairAction {
	return &PairAction{t: NewTurtle(<1-4>, <1-3>), count: 0}
}

func (p *PairAction) run() {
	p.mark()
	p.choose()
}

func (p *PairAction) mark() {
	p.count++
	p.t.前に進む()
}

func (p *PairAction) choose() {
	if p.count == 1 {
		p.t.右を向く()
	} else {
		p.t.左を向く()
	}
	p.t.前に進む()
}`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
