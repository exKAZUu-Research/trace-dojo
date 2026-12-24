import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goBreak1: {
    title: 'break文を使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-7>, <0-4>)
	for {
		if !t.前に進めるか() {
			break
		}
		t.前に進む()
	}
}`,
  },
  goBreak2: {
    title: 'break文を使おう(2)',
    program: `package main

func main() {
	t := NewTurtle(<2-5>, <2-5>)
	for {
		if !t.前に進めるか() {
			break
		}
		t.前に進む()
		t.右を向く()
		if !t.前に進めるか() {
			break
		}
		t.前に進む()
		t.左を向く()
	}
}`,
  },
  goBreak4: {
    title: 'break文を使おう(3)',
    program: `package main

func main() {
	t := NewTurtle(<2-5>, <2-5>)
	for i := 0; i < 3; i++ {
		for {
			if !t.前に進めるか() {
				break
			}
			t.前に進む()
		}
		t.左を向く()
	}
}`,
  },
  goBreak5: {
    title: 'break文を使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<3-6>, <3-6>)
	for i := 0; i < 3; i++ {
		for j := 0; j < 6; j++ {
			if !t.前に進めるか() {
				break
			}
			t.前に進む()
			if j%3 == 0 {
				t.左を向く()
			} else {
				t.右を向く()
			}
		}
		t.右を向く()
	}
}`,
  },
  goLabeledBreak: {
    title: 'break文を使おう(5)',
    program: `package main

func main() {
	t := NewTurtle(<2-7>, <0-2>)
外側:
	for i := 0; i < 4; i++ {
		for j := 0; j < 5; j++ {
			if !t.前に進めるか() {
				break 外側
			}
			t.前に進む()
		}
		t.右を向く()
	}
}`,
  },
  goContinue1: {
    title: 'continue文を使おう(1)',
    program: `package main

func main() {
	t := NewTurtle(<0-7>, <0-3>)
	for i := 0; i < <3-5>; i++ {
		if i == 0 {
			continue
		}
		t.前に進む()
	}
}`,
  },
  goContinue2: {
    title: 'continue文を使おう(2)',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-4>)
	for i := 0; i < <5-7>; i++ {
		if i%<2-4> == 1 {
			t.右を向く()
			continue
		}
		t.前に進む()
	}
}`,
  },
  goContinue3: {
    title: 'continue文を使おう(3)',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-4>)
	for i := 0; i < 2; i++ {
		for j := i * 4; j < 8; j++ {
			if j%4 == 1 {
				t.右を向く()
				continue
			} else if j%4 == 3 {
				t.左を向く()
				continue
			}
			t.前に進む()
		}
		t.左を向く()
	}
}`,
  },
  goContinue4: {
    title: 'continue文を使おう(4)',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-5>)
	for i := 0; i < 3; i++ {
		for j := i; j < 6; j++ {
			if j%2 == 0 {
				t.右を向く()
				continue
			}
			if t.前に進めるか() {
				t.前に進む()
			}
		}
		t.左を向く()
	}
}`,
  },
  goChallengeI6ThresholdBreak: {
    title: '合計が届いたら終了',
    program: `package main

func main() {
	sum := 0
	for i := 1; i < 5; i++ {
		sum += i
		if sum >= <3-5> {
			break
		}
	}
	t := NewTurtle(sum, <0-5>)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.jumps,
  },
  goChallengeI6BreakBeforeAction: {
    title: '進む前に終了',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 1)
	for i := 0; i < 4; i++ {
		if i == <1-4> {
			break
		}
		t.前に進む()
	}
	t.右を向く()
	t.前に進む()
	t.左を向く()
}`,
    generation: generation.jumps,
  },
  goChallengeI6BreakAfterAction: {
    title: '進んだ後に終了',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 1)
	for i := 0; i < 4; i++ {
		t.前に進む()
		if i == <1-4> {
			break
		}
	}
	t.後に戻る()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.jumps,
  },
  goChallengeI6InnerBreak: {
    title: '内側だけを抜ける',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, 2)
	for i := 0; i < 2; i++ {
		for j := 0; j < 3; j++ {
			t.前に進む()
			if j == i {
				break
			}
		}
		t.右を向く()
	}
}`,
    generation: generation.jumps,
  },
  goChallengeI6SkippedSum: {
    title: '加えない回',
    program: `package main

func main() {
	sum := 0
	for i := 1; i < 4; i++ {
		if i == <1-4> {
			continue
		}
		sum += i
	}
	t := NewTurtle(sum, 1)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.jumps,
  },
  goChallengeI6ProgressBeforeContinue: {
    title: '先に減らして次へ',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 1)
	remaining := <2-5>
	for remaining > 0 {
		remaining--
		if remaining == 1 {
			continue
		}
		t.前に進む()
	}
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.jumps,
  },
  goChallengeI6SkipThenStop: {
    title: '飛ばしてから止める',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 1)
	for i := 0; i < 5; i++ {
		if i == 1 {
			continue
		}
		if i == <2-5> {
			break
		}
		t.前に進む()
	}
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.jumps,
  },
  goChallengeI6GuardedExit: {
    title: 'ループを抜ける直前の動作',
    program: `package main

func main() {
	t := NewTurtle(<0-6>, <3-6>)
	for i := 0; i < 4; i++ {
		if !t.前に進めるか() {
			t.右を向く()
			break
		}
		t.前に進む()
	}
	t.前に進む()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.jumps,
  },
  goChallengeI6InnerContinue: {
    title: '内側の一回を飛ばす',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, 2)
	for i := 0; i < 2; i++ {
		for j := 0; j < 2; j++ {
			if j == i {
				continue
			}
			t.前に進む()
		}
		t.右を向く()
	}
}`,
    generation: generation.jumps,
  },
  goChallengeI6SwitchAndLoopExit: {
    title: 'switchの後でループを抜ける',
    program: `package main

func main() {
	t := NewTurtle(<1-6>, 2)
	for i := 0; i < 4; i++ {
		switch i {
		case 0:
			t.右を向く()
		default:
			t.前に進む()
		}
		if i == <1-4> {
			break
		}
		t.左を向く()
	}
}`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
