import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goException1: {
    title: 'エラー処理(1)',
    program: `package main

import "errors"

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawLine() error {
	for i := 0; i < 4; i++ {
		if !m.t.前に進めるか() {
			return errors.New("前に進めない！")
		}
		m.t.前に進む()
	}
	return nil
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-6>, <0-3>)}
	err := m.drawLine()
	if err == nil {
		err = m.drawLine()
	}
	if err != nil {
		m.t.右を向く()
		m.t.前に進む()
	}
}`,
  },
  goException2: {
    title: 'エラー処理(2)',
    program: `package main

import "errors"

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawLine() {
	for i := 0; i < 4; i++ {
		if !m.t.前に進めるか() {
			panic(errors.New("前に進めない！"))
		}
		m.t.前に進む()
	}
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-7>, <0-3>)}
	// panic しても、defer した関数は main を抜ける前に実行される。
	defer func() {
		m.t.右を向く()
	}()
	m.drawLine()
	m.drawLine()
	m.t.左を向く()
	m.t.前に進む()
}`,
  },
  goException3: {
    title: 'エラー処理(3)',
    program: `package main

import "errors"

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawLine() {
	for i := 0; i < 4; i++ {
		if !m.t.前に進めるか() {
			panic(errors.New("前に進めない！"))
		}
		m.t.前に進む()
	}
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-6>, <0-3>)}
	defer func() {
		if r := recover(); r != nil {
			m.t.右を向く()
			m.t.前に進む()
			m.t.左を向く()
		}
	}()
	m.drawLine()
	m.drawLine()
}`,
  },
  goException4: {
    title: 'エラー処理(4)',
    program: `package main

import "errors"

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) step() error {
	if !m.t.前に進めるか() {
		return errors.New("前に進めない！")
	}
	m.t.前に進む()
	return nil
}

func (m *MyTurtle) drawLine() error {
	for i := 0; i < 4; i++ {
		if err := m.step(); err != nil {
			m.t.右を向く()
			// 受け取ったエラーを、そのまま呼び出し元へ返す。
			return err
		}
	}
	return nil
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-6>, <0-3>)}
	err := m.drawLine()
	if err == nil {
		err = m.drawLine()
	}
	if err != nil {
		m.t.前に進む()
		m.t.右を向く()
	}
}`,
  },
  goException5: {
    title: 'エラー処理(5)',
    program: `package main

import "errors"

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawLine() {
	defer func() {
		if r := recover(); r != nil {
			m.t.右を向く()
			// recover した値で、もう一度 panic する。
			panic(r)
		}
	}()
	for i := 0; i < 4; i++ {
		if !m.t.前に進めるか() {
			panic(errors.New("前に進めない！"))
		}
		m.t.前に進む()
	}
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-6>, <0-3>)}
	defer func() {
		m.t.前に進む()
	}()
	m.drawLine()
	m.drawLine()
}`,
  },
  goOriginalException1: {
    title: '独自のエラー型(1)',
    program: `package main

type OutOfBoardError struct{}

func (e OutOfBoardError) Error() string {
	return "盤面の外に出る"
}

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) forward(steps int) error {
	for i := 0; i < steps; i++ {
		if !m.t.前に進めるか() {
			return OutOfBoardError{}
		}
		m.t.前に進む()
	}
	return nil
}

func (m *MyTurtle) drawLine() {
	if err := m.forward(4); err != nil {
		m.t.右を向く()
		m.t.前に進む()
	}
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-6>, <0-3>)}
	m.drawLine()
	m.drawLine()
}`,
  },
  goOriginalException2: {
    title: '独自のエラー型(2)',
    program: `package main

type OutOfBoardError struct {
	steps int
}

func (e *OutOfBoardError) Error() string {
	return "盤面の外に出る"
}

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawLine() error {
	for i := 0; i < 4; i++ {
		if !m.t.前に進めるか() {
			return &OutOfBoardError{steps: i}
		}
		m.t.前に進む()
	}
	return nil
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-5>, <0-2>)}
	err := m.drawLine()
	if err == nil {
		err = m.drawLine()
	}
	// 型アサーションで、エラーが *OutOfBoardError かどうかを確かめる。
	if e, ok := err.(*OutOfBoardError); ok {
		m.t.右を向く()
		for i := 0; i < e.steps; i++ {
			m.t.前に進む()
		}
	}
}`,
  },
  goOriginalException3: {
    title: '独自のエラー型(3)',
    program: `package main

type OutOfBoardError struct{}

func (e OutOfBoardError) Error() string {
	return "盤面の外に出る"
}

type ColoredError struct{}

func (e ColoredError) Error() string {
	return "塗られたマスに入る"
}

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawSquare() error {
	for i := 0; i < 4; i++ {
		if !m.t.前に進めるか() {
			return OutOfBoardError{}
		}
		if m.t.前のマスが塗られているか() {
			return ColoredError{}
		}
		m.t.前に進む()
		m.t.右を向く()
	}
	return nil
}

func main() {
	m := &MyTurtle{t: NewTurtle(<0-6>, <0-6>)}
	// 型 switch で、エラーの型ごとに処理を分ける。
	switch m.drawSquare().(type) {
	case OutOfBoardError:
		m.t.右を向く()
		m.t.前に進む()
	case ColoredError:
		m.t.前に進む()
		m.t.左を向く()
	}
}`,
  },
  goOriginalException4: {
    title: '独自のエラー型(4)',
    program: `package main

type OutOfBoardError struct{}

func (e OutOfBoardError) Error() string {
	return "盤面の外に出る"
}

type ColoredError struct{}

func (e ColoredError) Error() string {
	return "塗られたマスに入る"
}

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawSquare() error {
	for i := 0; i < 4; i++ {
		for j := 0; j < 2; j++ {
			if !m.t.前に進めるか() {
				return OutOfBoardError{}
			}
			if m.t.前のマスが塗られているか() {
				return ColoredError{}
			}
			m.t.前に進む()
		}
		m.t.右を向く()
	}
	return nil
}

func main() {
	m := &MyTurtle{t: NewTurtle(<5-7>, <0-5>)}
	// どちらの型のエラーも、error として同じように扱う。
	if err := m.drawSquare(); err != nil {
		m.t.左を向く()
		m.t.左を向く()
		m.t.前に進む()
	}
}`,
  },
  goOriginalException5: {
    title: '独自のエラー型(5)',
    program: `package main

type OutOfBoardError struct{}

func (e OutOfBoardError) Error() string {
	return "盤面の外に出る"
}

type ColoredError struct{}

func (e ColoredError) Error() string {
	return "塗られたマスに入る"
}

type MyTurtle struct {
	t *Turtle
}

func (m *MyTurtle) drawSquare(size int) error {
	for i := 0; i < 4; i++ {
		for j := 0; j < size; j++ {
			if !m.t.前に進めるか() {
				return OutOfBoardError{}
			}
			if m.t.前のマスが塗られているか() {
				return ColoredError{}
			}
			m.t.前に進む()
		}
		m.t.右を向く()
	}
	return nil
}

func main() {
	m := &MyTurtle{t: NewTurtle(<3-6>, <1-4>)}
	for n := 0; n < 3; n++ {
		switch m.drawSquare(n + 1).(type) {
		case OutOfBoardError:
			m.t.右を向く()
			m.t.右を向く()
		case ColoredError:
			m.t.前に進む()
			m.t.前に進む()
		}
	}
}`,
  },
  goChallengeII7ValidateBeforeMove: {
    title: '進む前に返すエラー',
    program: `package main

import "errors"

func advance(t *Turtle, count int) error {
	if count < 0 {
		return errors.New("歩数が負")
	}
	for i := 0; i < count; i++ {
		t.前に進む()
	}
	return nil
}

func main() {
	t := NewTurtle(<0-4>, <0-6>)
	if err := advance(t, -1); err != nil {
		t.右を向く()
		t.前に進む()
	}
	if err := advance(t, <1-3>); err == nil {
		t.左を向く()
		t.前に進む()
	}
}`,
    generation: generation.exceptions,
  },
  goChallengeII7PartialProgress: {
    title: '途中まで進んでから返すエラー',
    program: `package main

import "errors"

func risky(t *Turtle, count int) error {
	t.前に進む()
	if count == 0 {
		return errors.New("残りがない")
	}
	t.左を向く()
	return nil
}

func main() {
	t := NewTurtle(<0-5>, <0-5>)
	err := risky(t, 0)
	if err != nil {
		t.右を向く()
		t.前に進む()
	}
	err = risky(t, 1)
	if err == nil {
		t.前に進む()
	}
}`,
    generation: generation.exceptions,
  },
  goChallengeII7LocalRecovery: {
    title: '関数の中でrecoverして続ける',
    program: `package main

import "errors"

func visit(t *Turtle, value int) {
	defer func() {
		if r := recover(); r != nil {
			t.左を向く()
			t.後に戻る()
		}
	}()
	t.前に進む()
	if value == 0 {
		panic(errors.New("立ち止まる"))
	}
	t.右を向く()
}

func main() {
	t := NewTurtle(<1-6>, <0-6>)
	visit(t, 0)
	t.前に進む()
	visit(t, 1)
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
  goChallengeII7RethrowHeading: {
    title: '包んで返したエラーを見分ける',
    program: `package main

import (
	"errors"
	"fmt"
)

var errBlocked = errors.New("行き止まり")

func inner(t *Turtle, n int) error {
	t.前に進む()
	if n == 1 {
		return errBlocked
	}
	return nil
}

func outer(t *Turtle, n int) error {
	if err := inner(t, n); err != nil {
		t.右を向く()
		return fmt.Errorf("outer: %w", err)
	}
	return nil
}

func main() {
	t := NewTurtle(<0-5>, <0-5>)
	if err := outer(t, 1); errors.Is(err, errBlocked) {
		t.前に進む()
		t.前に進む()
	}
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
  goChallengeII7SecondRequestRejected: {
    title: '二度目の依頼で返す独自のエラー',
    program: `package main

type EmptyRequest struct{}

func (e EmptyRequest) Error() string {
	return "依頼が空"
}

func request(t *Turtle, amount int) error {
	if amount == 0 {
		return EmptyRequest{}
	}
	for i := 0; i < amount; i++ {
		t.前に進む()
	}
	return nil
}

func main() {
	t := NewTurtle(<0-6>, <0-5>)
	err := request(t, <1-3>)
	if err == nil {
		err = request(t, 0)
	}
	if _, ok := err.(EmptyRequest); ok {
		t.右を向く()
		t.前に進む()
	}
}`,
    generation: generation.exceptions,
  },
  goChallengeII7BudgetException: {
    title: 'エラーでbreakする繰り返し',
    program: `package main

type NoBudget struct{}

func (e NoBudget) Error() string {
	return "残りがない"
}

func check(remaining int) error {
	if remaining <= 0 {
		return NoBudget{}
	}
	return nil
}

func main() {
	t := NewTurtle(<0-6>, <0-4>)
	remaining := <1-3>
	for i := 0; i < 3; i++ {
		if err := check(remaining); err != nil {
			t.右を向く()
			break
		}
		t.前に進む()
		remaining--
	}
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
  goChallengeII7CatchEachIteration: {
    title: 'エラーでcontinueする繰り返し',
    program: `package main

type SkippedVisit struct{}

func (e SkippedVisit) Error() string {
	return "立ち寄らない"
}

func check(n int) error {
	if n == <0-3> {
		return SkippedVisit{}
	}
	return nil
}

func main() {
	t := NewTurtle(<0-4>, <0-5>)
	for i := 0; i < 3; i++ {
		if err := check(i); err != nil {
			t.右を向く()
			continue
		}
		t.前に進む()
	}
	t.前に進む()
	t.左を向く()
}`,
    generation: generation.exceptions,
  },
  goChallengeII7CatchWholeLoop: {
    title: 'panicで繰り返し全体から抜ける',
    program: `package main

import "errors"

func walk(t *Turtle, stop int) {
	defer func() {
		if r := recover(); r != nil {
			t.右を向く()
			t.前に進む()
		}
	}()
	for i := 0; i < 4; i++ {
		t.前に進む()
		if i == stop {
			panic(errors.New("ここまで"))
		}
	}
}

func main() {
	t := NewTurtle(<0-5>, <0-4>)
	walk(t, <0-2>)
	t.左を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.exceptions,
  },
  goChallengeII7TranslatedException: {
    title: 'エラーを別の型に変えて返す',
    program: `package main

import "errors"

type RouteAlert struct {
	steps int
}

func (e *RouteAlert) Error() string {
	return "道が途切れた"
}

func step(t *Turtle, n int) error {
	t.前に進む()
	if n == 0 {
		return errors.New("止まれ")
	}
	return nil
}

func convert(t *Turtle, n int) error {
	if err := step(t, n); err != nil {
		t.右を向く()
		return &RouteAlert{steps: <1-3>}
	}
	return nil
}

func main() {
	t := NewTurtle(<0-5>, <0-5>)
	err := convert(t, 0)
	var alert *RouteAlert
	if errors.As(err, &alert) {
		for i := 0; i < alert.steps; i++ {
			t.前に進む()
		}
	}
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
