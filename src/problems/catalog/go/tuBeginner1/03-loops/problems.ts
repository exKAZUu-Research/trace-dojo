import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goWhile1: {
    title: '条件だけのfor文を使おう(1)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-7>, <0-3>)
	i := 0
	for i < <3-5> {
		亀.前に進む()
		i++
	}
}`,
  },
  goWhile2: {
    title: '条件だけのfor文を使おう(2)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-7>, 6)
	n := <3-6>
	for n > 0 {
		亀.後に戻る()
		n--
	}
}`,
  },
  goWhile3: {
    title: '条件だけのfor文を使おう(3)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-6>, <0-6>)
	i := 0
	for i < <2-4> {
		i++
		亀.前に進む()
		亀.右を向く()
	}
}`,
  },
  goWhile4: {
    title: '条件だけのfor文を使おう(4)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-5>, <0-5>)
	亀.右を向く()
	i := <1-3>
	for i < 4 {
		亀.前に進む()
		亀.前に進む()
		亀.左を向く()
		i++
	}
}`,
  },
  goWhile5: {
    title: '条件だけのfor文を使おう(5)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-4>, <0-4>)
	i := <0-2>
	for i < 3 {
		亀.前に進む()
		亀.右を向く()
		亀.前に進む()
		亀.左を向く()
		i++
	}
}`,
  },
  goFor1: {
    title: 'for文を使おう(1)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-7>, <0-3>)
	for i := 0; i < <3-5>; i++ {
		亀.前に進む()
	}
}`,
  },
  goFor2: {
    title: 'for文を使おう(2)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-6>, <0-6>)
	for range <3-5> {
		亀.前に進む()
		亀.右を向く()
	}
}`,
  },
  goFor4: {
    title: 'for文を使おう(3)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-5>, <0-5>)
	i := <0-2>
	for ; i < 3; i++ {
		亀.前に進む()
		亀.右を向く()
	}
	亀.後に戻る()
}`,
  },
  goFor5: {
    title: 'for文を使おう(4)',
    program: `package main

func main() {
	x := 0
	for i := 2; i <= <3-6>; i++ {
		x += i
	}
	x /= 3
	亀 := NewTurtle(x+1, <0-6>)
	亀.前に進む()
}`,
  },
  goFor6: {
    title: 'for文を使おう(5)',
    program: `package main

func main() {
	a := <0-4>
	b := 100
	for i := <3-7>; i > 0; i-- {
		a += i
		b -= i
	}
	a /= 4
	b /= 5
	亀 := NewTurtle(a%6, b%6)
	亀.前に進む()
}`,
  },
  goFor7: {
    title: 'for文を使おう(6)',
    program: `package main

func main() {
	亀 := NewTurtle(<2-5>, <0-4>)
	sum := 0
	for i := 1; i <= <4-6>; i++ {
		sum += i
		亀.前に進む()
		亀.左を向く()
	}
	for i := sum / 4; i >= 0; i-- {
		亀.前に進む()
		亀.前に進む()
		亀.右を向く()
	}
}`,
  },
  goChallengeI3StrideCounter: {
    title: '二つずつ数える',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-5>)
	for i := 0; i < <3-7>; i += 2 {
		t.前に進む()
		t.右を向く()
	}
	t.後に戻る()
}`,
    generation: generation.loops,
  },
  goChallengeI3ConsumedBudget: {
    title: '二つずつ使う残り',
    program: `package main

func main() {
	t := NewTurtle(<0-6>, <0-4>)
	budget := <5-7>
	for budget > 0 {
		t.前に進む()
		budget -= 2
	}
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.loops,
  },
  goChallengeI3MultiplicativeStop: {
    title: '倍になるカウンター',
    program: `package main

func main() {
	t := NewTurtle(<0-6>, <0-4>)
	n := 1
	for n < 8 {
		t.前に進む()
		n *= 2
	}
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.loops,
  },
  goChallengeI3ChainedLoops: {
    title: '続けて使うカウンター',
    program: `package main

func main() {
	t := NewTurtle(<0-5>, <0-4>)
	n := <3-5>
	for n > 1 {
		t.前に進む()
		n--
	}
	t.右を向く()
	for n < 3 {
		t.前に進む()
		n++
	}
}`,
    generation: generation.loops,
  },
  goChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `package main

func main() {
	t := NewTurtle(<1-7>, <0-4>)
	i := 0
	limit := <4-6>
	for i < limit {
		t.前に進む()
		i++
		limit--
	}
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.loops,
  },
  goChallengeI3RemainderOrigin: {
    title: '合計の余りから出発',
    program: `package main

func main() {
	sum := <1-5>
	for i := range 3 {
		sum += i * 2
	}
	x := sum % 3
	y := sum / 3
	t := NewTurtle(x, y)
	t.前に進む()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.loops,
  },
  goChallengeI3ZeroPassSection: {
    title: '実行されない区間',
    program: `package main

func main() {
	t := NewTurtle(<0-4>, <0-6>)
	t.前に進む()
	for i := 3; i < 2; i++ {
		t.後に戻る()
	}
	t.右を向く()
	for j := 0; j < <2-4>; j++ {
		t.前に進む()
	}
	t.左を向く()
}`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
