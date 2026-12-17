import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goArray1: {
    title: 'スライスを使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, <0-3>)
	steps := [3]int{2, <1-4>, 1}
	for i := 0; i < len(steps); i++ {
		N歩前に進める(t, steps[i])
		t.右を向く()
	}
}

func N歩前に進める(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}`,
  },
  goArray3: {
    title: 'スライスを使おう(2)',
    program: `package main

func main() {
	t := NewTurtle(<1-4>, 1)
	cmds := []int{0, 1, 0, 2, 0}
	for i := 0; i < len(cmds); i++ {
		switch cmds[i] {
		case 0:
			t.前に進む()
		case 1:
			t.右を向く()
		case 2:
			t.左を向く()
		}
	}
}`,
  },
  goArray4: {
    title: 'スライスを使おう(3)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, 2)
	cmds := []int{1, 0, 2, 0}
	cmds = append(cmds, 0)
	for _, cmd := range cmds {
		switch cmd {
		case 0:
			t.前に進む()
		case 1:
			t.右を向く()
		case 2:
			t.左を向く()
		}
	}
}`,
  },
  goArray5: {
    title: 'スライスを使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, 0)
	cmds := []int{0, 3, 0, 1, 0, 2, 0}
	steps := 1
	for _, cmd := range cmds {
		switch cmd {
		case 0:
			for i := 0; i < steps; i++ {
				t.前に進む()
			}
		case 1:
			t.右を向く()
		case 2:
			t.左を向く()
		case 3:
			steps++
		}
	}
}`,
  },
  goString1: {
    title: '文字列を使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<1-4>, 1)
	s := "frflf"
	for i := 0; i < len(s); i++ {
		switch s[i : i+1] {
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
  goString2: {
    title: '文字列を使おう(2)',
    program: `package main

import "strings"

func main() {
	t := NewTurtle(<0-3>, 1)
	s := "ff" + strings.Repeat("rfl", <1-3>) + "b"
	for i := 0; i < len(s); i++ {
		switch s[i : i+1] {
		case "f":
			t.前に進む()
		case "r":
			t.右を向く()
		case "l":
			t.左を向く()
		case "b":
			t.後に戻る()
		}
	}
}`,
  },
  goString3: {
    title: '文字列を使おう(3)',
    program: `package main

import "strings"

func main() {
	t := NewTurtle(<0-3>, 2)
	s := "frffl"
	for _, ch := range strings.Split(s, "") {
		switch ch {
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
  goString4: {
    title: '文字列を使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<1-4>, 1)
	cmds := []string{"ri", "aa", "fo"}
	for _, cmd := range cmds {
		t.前に進む()
		parse(t, cmd)
	}
}

func parse(t *Turtle, c string) {
	if c == "fo" {
		t.前に進む()
	} else if c == "ri" {
		t.右を向く()
	}
}`,
  },
  goString5: {
    title: '文字列を使おう(5)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, 1)
	cmds := []string{"ri", "add", "fo", "add", "le", "fo", "fo"}
	x := 0
	for _, cmd := range cmds {
		parse(t, cmd, x)
		if cmd == "add" {
			x++
		}
	}
}

func parse(t *Turtle, c string, x int) {
	if c == "fo" {
		N歩前に進める(t, x)
	} else if c == "ri" {
		t.右を向く()
	} else if c == "le" {
		t.左を向く()
	}
}

func N歩前に進める(t *Turtle, n int) {
	for i := 0; i < n; i++ {
		t.前に進む()
	}
}`,
  },
  goChallengeI8ReverseArray: {
    title: '後ろから読むスライス',
    program: `package main

func main() {
	values := []int{1, <2-5>, 3}
	x := 0
	for i := len(values) - 1; i >= 1; i-- {
		x = values[i] - x
	}
	t := NewTurtle(x+2, 1)
	t.前に進む()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeI8MutateBeforeRead: {
    title: '別の名前から書き換えたスライス',
    program: `package main

func main() {
	values := []int{1, <0-3>}
	alias := values
	alias[0] = values[1] + 1
	total := 0
	for _, v := range values {
		total += v
	}
	t := NewTurtle(total, 1)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeI8AdjacentComparison: {
    title: '隣の値を比べる',
    program: `package main

func main() {
	t := NewTurtle(<1-4>, 2)
	values := []int{1, 3, 2}
	for i := 0; i < len(values)-1; i++ {
		if values[i] < values[i+1] {
			t.右を向く()
		}
		t.前に進む()
	}
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeI8FirstMatch: {
    title: '最初の一致を探す',
    program: `package main

func main() {
	values := []int{2, 4, 4}
	found := 0
	for i := 0; i < len(values); i++ {
		if values[i] == 4 {
			found = i
			break
		}
	}
	t := NewTurtle(found, <1-4>)
	t.前に進む()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeI8CopiedElement: {
    title: '配列の代入はコピー',
    program: `package main

func main() {
	a := [2]int{<1-4>, 3}
	b := a
	b[0]++
	t := NewTurtle(a[0], b[0])
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.arrays,
  },
  goChallengeI8CharacterCount: {
    title: '文字を数える',
    program: `package main

import "strings"

func main() {
	text := "banana"
	count := strings.Count(text, "a")
	t := NewTurtle(<0-3>, 1)
	for i := 0; i < count; i++ {
		t.前に進む()
	}
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeI8ReverseCharacters: {
    title: '文字列を逆に読む',
    program: `package main

func main() {
	t := NewTurtle(<2-5>, 2)
	text := "oxo"
	for i := len(text) - 1; i >= 0; i-- {
		if text[i : i+1] == "x" {
			t.左を向く()
		} else {
			t.前に進む()
		}
	}
	t.後に戻る()
}`,
    generation: generation.arrays,
  },
  goChallengeI8StringEquality: {
    title: '文字列の一致で選ぶ',
    program: `package main

func main() {
	label := "east"
	positions := []int{1, <3-6>}
	index := 0
	if label == "east" {
		index = 1
	}
	t := NewTurtle(positions[index], 2)
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeI8WordLengths: {
    title: '単語の長さの合計',
    program: `package main

func main() {
	words := []string{"go", "up"}
	total := 0
	for _, w := range words {
		total += len(w)
	}
	t := NewTurtle(total, <1-4>)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
  goChallengeI8DelimiterStop: {
    title: '区切りで止める',
    program: `package main

func main() {
	text := "ab|c"
	count := 0
	for i := 0; i < len(text); i++ {
		if text[i : i+1] == "|" {
			break
		}
		count++
	}
	t := NewTurtle(count, <1-4>)
	t.前に進む()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
