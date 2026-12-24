import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goEncapsulation: {
    title: 'フィールドを直接変えよう(1)',
    program: `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func (m *MyTurtle) MoveForward() {
	for i := 0; i < m.speed; i++ {
		m.t.前に進む()
	}
}

func main() {
	t := &MyTurtle{t: NewTurtle(<0-7>, 0), speed: <1-3>}
	t.MoveForward()
	t.speed = <1-4>
	t.MoveForward()
}`,
  },
  goWithoutEncapsulation: {
    title: 'フィールドを直接変えよう(2)',
    program: `package main

type SquareTurtle struct {
	t    *Turtle
	size int
}

func drawSquare(s *SquareTurtle) {
	for i := 0; i < 4; i++ {
		for j := 0; j < s.size-1; j++ {
			s.t.前に進む()
		}
		s.t.右を向く()
	}
}

func main() {
	t := &SquareTurtle{t: NewTurtle(<0-4>, <0-4>), size: <2-4>}
	drawSquare(t)
	t.size = <2-5>
	drawSquare(t)
}`,
  },
  goWithEncapsulation: {
    title: 'ゲッターとセッター(1)',
    program: `package main

type SquareTurtle struct {
	t    *Turtle
	size int
}

func (s *SquareTurtle) SetSize(size int) {
	s.size = size
}

func (s *SquareTurtle) Draw() {
	for i := 0; i < 4; i++ {
		for j := 0; j < s.size-1; j++ {
			s.t.前に進む()
		}
		s.t.左を向く()
	}
}

func main() {
	t := &SquareTurtle{t: NewTurtle(<2-7>, <0-4>), size: <2-4>}
	t.Draw()
	t.SetSize(<2-4>)
	t.Draw()
}`,
  },
  goWithoutEncapsulation2: {
    title: 'フィールドを直接変えよう(3)',
    program: `package main

type CurveTurtle struct {
	t     *Turtle
	speed int
}

func drawCurve(c *CurveTurtle) {
	drawLine(c)
	c.t.右を向く()
	drawLine(c)
}

func drawLine(c *CurveTurtle) {
	for i := 0; i < c.speed; i++ {
		c.t.前に進む()
	}
	c.speed++
}

func main() {
	t := &CurveTurtle{t: NewTurtle(<0-3>, <0-4>), speed: <1-3>}
	drawCurve(t)
}`,
  },
  goWithEncapsulation3: {
    title: 'ゲッターとセッター(2)',
    program: `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func NewMyTurtle(x, y, speed int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y), speed: speed}
}

func (m *MyTurtle) Speed() int {
	return m.speed
}

func (m *MyTurtle) MoveForward() {
	for i := 0; i < m.speed; i++ {
		m.t.前に進む()
	}
}

func main() {
	t := NewMyTurtle(<0-3>, 0, <1-3>)
	t.MoveForward()
	t.MoveForward()
	// 参照が無くなった亀は、盤面から消える。
	t = NewMyTurtle(<3-7>, 2, t.Speed()*2)
	t.MoveForward()
}`,
  },
  goWithEncapsulation4: {
    title: '範囲を確かめるメソッド(1)',
    program: `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func NewMyTurtle(x, y, speed int) *MyTurtle {
	m := &MyTurtle{t: NewTurtle(x, y)}
	m.SetSpeed(speed)
	return m
}

func (m *MyTurtle) Speed() int {
	return m.speed
}

func (m *MyTurtle) SetSpeed(speed int) {
	if speed < 0 {
		m.speed = 0
	} else if 5 < speed {
		m.speed = 5
	} else {
		m.speed = speed
	}
}

func (m *MyTurtle) MoveForward() {
	for i := 0; i < m.speed; i++ {
		m.t.前に進む()
	}
}

func (m *MyTurtle) MoveBackward() {
	for i := 0; i < m.speed; i++ {
		m.t.後に戻る()
	}
}

func main() {
	t := NewMyTurtle(<0-7>, <0-2>, 2)
	t.MoveForward()
	t.SetSpeed(t.Speed() * 3 / 2)
	t.MoveForward()
	t.SetSpeed(-1)
	t.MoveForward()
	t.SetSpeed(99)
	t.MoveBackward()
}`,
  },
  goWithEncapsulation5: {
    title: '範囲を確かめるメソッド(2)',
    program: `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func NewMyTurtle(x, y, speed int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y), speed: speed}
}

func (m *MyTurtle) MoveForward() {
	n := m.speed
	if n < 0 {
		n = -n
	}
	for i := 0; i < n; i++ {
		m.t.前に進む()
	}
}

func (m *MyTurtle) ChangeSpeed(speed int) {
	if m.speed*speed < 0 {
		m.t.右を向く()
		m.t.右を向く()
	}
	m.speed = speed
}

func main() {
	t := NewMyTurtle(<0-7>, 0, <2-4>)
	t.MoveForward()
	t.ChangeSpeed(-<1-3>)
	t.MoveForward()
	t.ChangeSpeed(<3-5>)
	t.MoveForward()
}`,
  },
  goWithEncapsulation6: {
    title: 'ゲッターとセッター(3)',
    program: `package main

type MyTurtle struct {
	t *Turtle
}

func NewMyTurtle(x, y int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y)}
}

func (m *MyTurtle) MoveForward() {
	m.t.前に進む()
}

func (m *MyTurtle) SetPosition(x, y int) {
	// 元の亀は参照が無くなり、盤面から消える。
	m.t = NewTurtle(x, y)
}

func main() {
	t := NewMyTurtle(<2-5>, <2-5>)
	t.MoveForward()
	t.MoveForward()
	t.SetPosition(<0-2>, 0)
	t.MoveForward()
	t.SetPosition(6, <5-7>)
}`,
  },
  goWithEncapsulation7: {
    title: 'ゲッターとセッター(4)',
    program: `package main

type MyTurtle struct {
	t         *Turtle
	operation string
}

func NewMyTurtle(x, y int) *MyTurtle {
	return &MyTurtle{t: NewTurtle(x, y), operation: "F"}
}

func (m *MyTurtle) SetOperation(op string) {
	m.operation = op
}

func (m *MyTurtle) Operate() {
	for i := 0; i < len(m.operation); i++ {
		switch m.operation[i : i+1] {
		case "F":
			m.t.前に進む()
		case "B":
			m.t.後に戻る()
		case "R":
			m.t.右を向く()
		case "L":
			m.t.左を向く()
		}
	}
}

func main() {
	t := NewMyTurtle(<0-6>, <0-4>)
	t.SetOperation("FFRFR")
	t.Operate()
	t.SetOperation("ABC")
	t.Operate()
}`,
  },

  goChallengeII3RejectRequest: {
    generation: generation.modifiers,
    title: '範囲外の設定を受け付けない',
    program: `package main

type Vault struct {
	t      *Turtle
	amount int
}

func NewVault() *Vault {
	return &Vault{t: NewTurtle(<1-6>, <1-6>), amount: 1}
}

func (v *Vault) SetAmount(value int) {
	if value >= 0 && value <= 2 {
		v.amount = value
	}
}

func (v *Vault) Use() {
	if v.amount == 2 {
		v.t.前に進む()
	}
	v.t.右を向く()
}

func main() {
	v := NewVault()
	v.SetAmount(2)
	v.Use()
	v.SetAmount(4)
	v.Use()
	v.SetAmount(0)
	v.Use()
	v.Use()
}`,
  },
  goChallengeII3SpendRequest: {
    generation: generation.modifiers,
    title: 'まとめて使える残り回数',
    program: `package main

type Vault struct {
	t    *Turtle
	left int
}

func NewVault() *Vault {
	return &Vault{t: NewTurtle(<0-7>, <0-6>), left: 3}
}

func (v *Vault) Spend(requested int) {
	if requested <= v.left {
		v.left -= requested
		v.t.前に進む()
	}
	v.t.右を向く()
}

func main() {
	v := NewVault()
	v.Spend(2)
	v.Spend(2)
	v.Spend(1)
	v.Spend(1)
}`,
  },
  goChallengeII3ToggleMode: {
    generation: generation.modifiers,
    title: 'メソッドで方向モードを切り替える',
    program: `package main

type Vault struct {
	t     *Turtle
	right bool
}

func NewVault() *Vault {
	return &Vault{t: NewTurtle(<0-6>, <0-5>), right: true}
}

func (v *Vault) Toggle() {
	v.right = !v.right
}

func (v *Vault) Move() {
	if v.right {
		v.t.右を向く()
	} else {
		v.t.左を向く()
	}
	v.t.前に進む()
}

func main() {
	v := NewVault()
	v.Move()
	v.Toggle()
	v.Move()
	v.Move()
	v.Toggle()
	v.Move()
}`,
  },
  goChallengeII3ResetCounter: {
    generation: generation.modifiers,
    title: 'カウンタだけを戻すメソッド',
    program: `package main

type Vault struct {
	t     *Turtle
	count int
}

func NewVault() *Vault {
	return &Vault{t: NewTurtle(<0-5>, <1-7>), count: 0}
}

func (v *Vault) Reset() {
	v.count = 0
}

func (v *Vault) Pulse() {
	v.count++
	if v.count == 1 {
		v.t.右を向く()
	}
	v.t.前に進む()
}

func main() {
	v := NewVault()
	v.Pulse()
	v.Pulse()
	v.Reset()
	v.Pulse()
}`,
  },
  goChallengeII3SavedGetter: {
    generation: generation.modifiers,
    title: '取得した数と現在の数',
    program: `package main

type Vault struct {
	t     *Turtle
	count int
}

func NewVault() *Vault {
	return &Vault{t: NewTurtle(<0-5>, <0-4>), count: 1}
}

func (v *Vault) Count() int {
	return v.count
}

func (v *Vault) Increase() {
	v.count++
	v.t.前に進む()
}

func (v *Vault) Choose(saved int) {
	if saved < v.count {
		v.t.右を向く()
	} else {
		v.t.左を向く()
	}
	v.t.前に進む()
}

func main() {
	v := NewVault()
	saved := v.Count()
	v.Increase()
	v.Choose(saved)
	current := v.Count()
	v.Choose(current)
	v.Increase()
	v.Choose(saved)
}`,
  },
  goChallengeII3TransferCredit: {
    generation: generation.modifiers,
    title: '取り出した値を別の操作へ渡す',
    program: `package main

type Vault struct {
	t      *Turtle
	credit int
}

func NewVault() *Vault {
	return &Vault{t: NewTurtle(<0-6>, <1-7>), credit: 2}
}

func (v *Vault) Withdraw() int {
	old := v.credit
	v.credit = 0
	return old
}

func (v *Vault) Deposit(value int) {
	v.credit += value
}

func (v *Vault) Mark() {
	if v.credit > 1 {
		v.t.前に進む()
	}
	v.t.右を向く()
}

func main() {
	v := NewVault()
	taken := v.Withdraw()
	v.Mark()
	v.Deposit(taken)
	v.Mark()
	v.Mark()
}`,
  },
  goChallengeII3PairedUpdate: {
    generation: generation.modifiers,
    title: '二つの状態を一緒に更新',
    program: `package main

type Vault struct {
	t      *Turtle
	width  int
	height int
}

func NewVault() *Vault {
	return &Vault{t: NewTurtle(<0-4>, <0-7>), width: 1, height: 1}
}

func (v *Vault) Resize(x, y int) {
	v.width = x
	v.height = y
}

func (v *Vault) Mark() {
	if v.width > v.height {
		v.t.右を向く()
	}
	v.t.前に進む()
}

func main() {
	v := NewVault()
	v.Resize(2, 1)
	v.Mark()
	v.Resize(1, 2)
	v.Mark()
	v.Mark()
}`,
  },
  goChallengeII3ThresholdPulse: {
    generation: generation.modifiers,
    title: '要求がたまったら動く',
    program: `package main

type Vault struct {
	t       *Turtle
	pending int
}

func NewVault() *Vault {
	return &Vault{t: NewTurtle(<0-6>, <0-6>), pending: 0}
}

func (v *Vault) Request() {
	v.pending++
	if v.pending == 2 {
		v.t.前に進む()
		v.t.右を向く()
		v.pending = 0
	}
}

func main() {
	v := NewVault()
	v.Request()
	v.Request()
	v.Request()
	v.Request()
}`,
  },
} satisfies Record<string, Problem>;
