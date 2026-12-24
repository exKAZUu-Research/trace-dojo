import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goDoubleLoop1: {
    title: '二重ループ(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-5>)
	for i := 0; i < <2-5>; i++ {
		for j := 0; j < <1-3>; j++ {
			t.前に進む()
		}
		t.右を向く()
	}
}`,
  },
  goDoubleLoop3: {
    title: '二重ループ(2)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-3>)
	for i := <3-5>; i > 0; i-- {
		for j := 0; j < i; j++ {
			t.前に進む()
		}
		t.右を向く()
	}
}`,
  },
  goDoubleLoop4: {
    title: '二重ループ(3)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-3>)
	for i := <2-4>; i > 0; i-- {
		j := i
		for j >= 0 {
			t.前に進む()
			j--
		}
		t.右を向く()
	}
}`,
  },
  goDoubleLoop5: {
    title: '二重ループ(4)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, 0)
	for i := 0; i < 3; i++ {
		for j := <0-2>; j <= i; j++ {
			t.前に進む()
		}
		t.右を向く()
		for k := <0-2>; k < i; k++ {
			t.前に進む()
		}
		t.左を向く()
	}
}`,
  },
  goIf1: {
    title: 'if文を使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-4>)
	for i := 0; i < <7-9>; i++ {
		t.前に進む()
		if i%3 == 2 {
			t.右を向く()
		}
	}
}`,
  },
  goIf2: {
    title: 'if文を使おう(2)',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-4>)
	t.右を向く()
	for i := 0; i < <6-8>; i++ {
		t.前に進む()
		if r := i % 3; r == 1 {
			t.左を向く()
		}
	}
}`,
  },
  goIf3: {
    title: 'if文を使おう(3)',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-4>)
	for i := 0; i < <4-6>; i++ {
		t.前に進む()
		if i%2 == 0 {
			t.右を向く()
		} else {
			t.左を向く()
		}
	}
}`,
  },
  goIf5: {
    title: 'if文を使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-4>)
	for i := 0; i < <2-4>; i++ {
		for j := 0; j < 2; j++ {
			if j%2 == 0 {
				t.前に進む()
			} else {
				t.右を向く()
			}
		}
		t.前に進む()
		t.左を向く()
	}
}`,
  },
  goChallengeI4InnerCountdown: {
    title: '内側で数え直す',
    program: `package main

func main() {
	t := NewTurtle(<2-7>, <3-7>)
	for i := 0; i < 2; i++ {
		for j := <1-3>; j > 0; j-- {
			t.後に戻る()
		}
		t.右を向く()
	}
	t.前に進む()
}`,
    generation: generation.branches,
  },
  goChallengeI4EmptyInnerPass: {
    title: '空の内側ループ',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <2-6>)
	for i := 0; i < <2-4>; i++ {
		for j := 0; j < i; j++ {
			t.前に進む()
		}
		t.右を向く()
	}
	t.後に戻る()
}`,
    generation: generation.branches,
  },
  goChallengeI4GridAccumulator: {
    title: '二重ループの合計',
    program: `package main

func main() {
	sum := <0-3>
	for i := 0; i < 2; i++ {
		for j := 0; j < 2; j++ {
			sum += i + j
		}
	}
	t := NewTurtle(sum, <1-4>)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.branches,
  },
  goChallengeI4DependentStart: {
    title: '外側から始まる番号',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-3>)
	for i := 0; i < 2; i++ {
		for j := i; j < <2-4>; j++ {
			t.前に進む()
		}
		t.右を向く()
	}
	t.後に戻る()
}`,
    generation: generation.branches,
  },
  goChallengeI4UpdatedCondition: {
    title: '更新してから判定',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-7>)
	n := 0
	for i := 0; i < <3-5>; i++ {
		n++
		if n < 2 {
			t.右を向く()
		} else {
			t.前に進む()
		}
	}
}`,
    generation: generation.branches,
  },
  goChallengeI4IndependentConditions: {
    title: '二つの判定',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-7>)
	state := 0
	for i := 0; i < <2-4>; i++ {
		if state == 0 {
			state = 1
			t.右を向く()
		}
		if state == 1 {
			t.前に進む()
		}
	}
}`,
    generation: generation.branches,
  },
  goChallengeI4NestedConditions: {
    title: '内側まで進む判定',
    program: `package main

func main() {
	t := NewTurtle(<0-2>, <0-6>)
	for i := 0; i < <3-5>; i++ {
		if i > 0 {
			if i == 1 {
				t.右を向く()
			} else {
				t.前に進む()
			}
		}
		t.前に進む()
	}
}`,
    generation: generation.branches,
  },
  goChallengeI4BranchAssignment: {
    title: '分岐で変わる値',
    program: `package main

func main() {
	x := <0-3>
	for i := 0; i < 2; i++ {
		if i == 0 {
			x += 2
		} else {
			x--
		}
	}
	t := NewTurtle(x, <0-6>)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.branches,
  },
  goChallengeI4LaggedState: {
    title: '一つ前の値で判定',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-6>)
	previous := 0
	for i := 1; i < <4-6>; i++ {
		if previous == 1 {
			t.右を向く()
		} else {
			t.前に進む()
		}
		previous = i
	}
}`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
