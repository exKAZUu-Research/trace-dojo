import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goElseIf1: {
    title: 'else if文を使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-5>)
	for i := 0; i < <4-7>; i++ {
		if i < 2 {
			t.前に進む()
		} else if i == 2 {
			t.左を向く()
		} else {
			t.後に戻る()
		}
	}
}`,
  },
  goElseIf2: {
    title: 'else if文を使おう(2)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, <0-4>)
	for i := 0; i < <5-8>; i++ {
		if i%4 == 0 {
			t.前に進む()
		} else if i%4 == 1 {
			t.右を向く()
		} else if i%4 == 2 {
			t.前に進む()
		} else {
			t.左を向く()
		}
	}
}`,
  },
  goElseIf3: {
    title: 'else if文を使おう(3)',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-5>)
	for i := 0; i < 7; i++ {
		if i < 2 {
			t.前に進む()
		} else if i == 2 {
			t.左を向く()
		} else if i == <4-6> {
			t.右を向く()
		} else {
			t.後に戻る()
		}
	}
}`,
  },
  goElseIf4: {
    title: 'else if文を使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-6>)
	for i := 0; i < <6-8>; i++ {
		if r := i % 5; r == 0 {
			t.前に進む()
		} else if r == 1 {
			t.左を向く()
		} else if r == 2 {
			t.後に戻る()
		} else {
			t.右を向く()
		}
	}
}`,
  },
  goSwitch1: {
    title: 'switch文を使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, <0-5>)
	for i := 0; i < <5-8>; i++ {
		switch i {
		case 0, 1:
			t.前に進む()
		case 2:
			t.左を向く()
		default:
			t.後に戻る()
		}
	}
}`,
  },
  goSwitch2: {
    title: 'switch文を使おう(2)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, <0-4>)
	for i := 0; i < <5-8>; i++ {
		switch i % 4 {
		case 1:
			t.右を向く()
		case 3:
			t.左を向く()
		default:
			t.前に進む()
		}
	}
}`,
  },
  goSwitch3: {
    title: 'switch文を使おう(3)',
    program: `package main

func main() {
	t := NewTurtle(<2-6>, <0-3>)
	for i := 0; i < <6-8>; i++ {
		switch i {
		case 0:
			t.前に進む()
			fallthrough
		case 1:
			t.前に進む()
		case 2:
			t.左を向く()
		case 4, 5:
			t.右を向く()
		default:
			t.後に戻る()
		}
	}
}`,
  },
  goSwitch4: {
    title: 'switch文を使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<0-7>, <0-3>)
	for i := 0; i < <7-9>; i++ {
		switch {
		case i < 2:
			t.前に進む()
		case i == 3:
			t.右を向く()
		case i > 5:
			t.後に戻る()
		default:
			t.左を向く()
		}
	}
}`,
  },
  goSwitch5: {
    title: 'switch文を使おう(5)',
    program: `package main

func main() {
	t := NewTurtle(<0-3>, <0-5>)
	for i := 0; i < <9-11>; i++ {
		switch r := i % 6; r {
		case 0:
			t.左を向く()
		case 1, 2:
			t.後に戻る()
		case 3:
			t.右を向く()
		default:
			t.前に進む()
		}
	}
}`,
  },
  goChallengeI5OverlappingRanges: {
    title: '重なる条件',
    program: `package main

func main() {
	t := NewTurtle(<1-6>, 2)
	for n := 1; n < 4; n++ {
		if n < 3 {
			t.前に進む()
		} else if n < 4 {
			t.右を向く()
		} else {
			t.後に戻る()
		}
	}
	t.前に進む()
}`,
    generation: generation.selection,
  },
  goChallengeI5DescendingCategories: {
    title: '減りながら分岐',
    program: `package main

func main() {
	t := NewTurtle(<1-5>, 2)
	for n := 3; n > 0; n-- {
		if n > 2 {
			t.前に進む()
			t.右を向く()
		} else if n == 2 {
			t.前に進む()
		} else {
			t.左を向く()
			t.前に進む()
		}
	}
}`,
    generation: generation.selection,
  },
  goChallengeI5ComputedSelector: {
    title: '計算した番号で選ぶ',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 2)
	total := 0
	for i := 1; i < 4; i++ {
		total += i
		switch total % 3 {
		case 0:
			t.前に進む()
		default:
			t.右を向く()
		}
	}
}`,
    generation: generation.selection,
  },
  goChallengeI5GroupedState: {
    title: 'まとめられた番号',
    program: `package main

func main() {
	x := <0-3>
	for n := 1; n < 4; n++ {
		switch n {
		case 1, 3:
			x++
		default:
			x += 2
		}
	}
	t := NewTurtle(x, 1)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.selection,
  },
  goChallengeI5DefaultTransition: {
    title: '既定から次の状態へ',
    program: `package main

func main() {
	t := NewTurtle(<1-5>, 2)
	state := 4
	for i := 0; i < 2; i++ {
		switch state {
		case 1:
			t.前に進む()
		default:
			state = 1
			t.右を向く()
		}
	}
	t.前に進む()
}`,
    generation: generation.selection,
  },
  goChallengeI5CaseSequence: {
    title: '一つのケースの二命令',
    program: `package main

func main() {
	t := NewTurtle(<2-6>, 2)
	for n := 0; n < 2; n++ {
		switch n {
		case 0:
			t.前に進む()
			t.左を向く()
		default:
			t.後に戻る()
			t.右を向く()
		}
	}
	t.前に進む()
}`,
    generation: generation.selection,
  },
  goChallengeI5SwitchThenCondition: {
    title: '選んだ後に判定',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, 2)
	state := 0
	for i := 0; i < 2; i++ {
		switch i {
		case 0:
			state = 1
		default:
			state = 2
		}
		if state == 1 {
			t.右を向く()
		}
		t.前に進む()
	}
}`,
    generation: generation.selection,
  },
  goChallengeI5AssignmentPriority: {
    title: '先に成立する条件',
    program: `package main

func main() {
	x := <1-4>
	n := 2
	if n <= 2 {
		x += n
	} else if n == 2 {
		x = 1
	} else {
		x = 4
	}
	y := x - 1
	t := NewTurtle(x, y)
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.selection,
  },
  goChallengeI5NestedSelection: {
    title: 'ケースの中の判定',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, 2)
	for i := 0; i < 3; i++ {
		switch i % 2 {
		case 0:
			if i == 0 {
				t.右を向く()
			} else {
				t.左を向く()
			}
		default:
			t.前に進む()
		}
		t.前に進む()
	}
}`,
    generation: generation.selection,
  },
  goChallengeI5StateCycle: {
    title: '巡る状態',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 2)
	state := 0
	for i := 0; i < 3; i++ {
		switch state {
		case 0:
			t.前に進む()
			state = 2
		case 2:
			t.右を向く()
			state = 1
		default:
			t.前に進む()
			state = 0
		}
	}
}`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
