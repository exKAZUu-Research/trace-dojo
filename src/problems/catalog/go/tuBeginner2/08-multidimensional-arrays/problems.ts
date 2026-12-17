import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goTwoDimensionalArray1: {
    title: '二次元スライス(1)',
    program: `package main

func main() {
	arr := [][]int{{0, <2-4>}, {1, 1}, {0, 2}, {2, <1-3>}, {0, 1}}
	t := NewTurtle(<0-5>, <0-3>)
	for i := 0; i < len(arr); i++ {
		c := arr[i][1]
		switch arr[i][0] {
		case 0:
			for j := 0; j < c; j++ {
				t.前に進む()
			}
		case 1:
			for j := 0; j < c; j++ {
				t.右を向く()
			}
		case 2:
			for j := 0; j < c; j++ {
				t.左を向く()
			}
		}
	}
}`,
  },
  goTwoDimensionalArray2: {
    title: '二次元スライス(2)',
    program: `package main

func main() {
	arr := [][]int{{0, <2-4>}, {1}, {0, 2}, {2}, {0, <1-3>}}
	t := NewTurtle(<0-5>, <0-2>)
	for _, row := range arr {
		switch row[0] {
		case 0:
			c := row[1]
			for j := 0; j < c; j++ {
				t.前に進む()
			}
		case 1:
			t.右を向く()
		case 2:
			t.左を向く()
		}
	}
}`,
  },
  goTwoDimensionalArray3: {
    title: '二次元スライス(3)',
    program: `package main

const (
	forward   = 0
	turnRight = 1
	turnLeft  = 2
)

func main() {
	arr := [][]int{
		{forward, <2-4>},
		{turnRight},
		{forward, 2},
		{turnLeft},
		{forward, 1},
	}
	t := NewTurtle(<0-5>, <0-3>)
	for _, command := range arr {
		moveTurtle(t, command)
	}
}

func moveTurtle(t *Turtle, command []int) {
	switch command[0] {
	case forward:
		steps := command[1]
		for j := 0; j < steps; j++ {
			t.前に進む()
		}
	case turnRight:
		t.右を向く()
	case turnLeft:
		t.左を向く()
	}
}`,
  },
  goTwoDimensionalArray4: {
    title: '二次元スライス(4)',
    program: `package main

const (
	forward   = 0
	turnRight = 1
	turnLeft  = 2
	putTurtle = 3
)

func main() {
	arr := [][]int{
		{putTurtle, <0-5>, <0-3>},
		{forward, 3},
		{turnRight},
		{forward, 2},
		{turnLeft},
		{forward, 1},
	}
	var turtle *Turtle
	for i := 0; i < len(arr); i++ {
		command := arr[i][0]
		switch command {
		case putTurtle:
			turtle = NewTurtle(arr[i][1], arr[i][2])
		case forward:
			steps := arr[i][1]
			for j := 0; j < steps; j++ {
				turtle.前に進む()
			}
		case turnRight:
			turtle.右を向く()
		case turnLeft:
			turtle.左を向く()
		}
	}
}`,
  },
  goTwoDimensionalArray5: {
    title: '二次元スライス(5)',
    program: `package main

const (
	forward   = 0
	turnRight = 1
	turnLeft  = 2
	putTurtle = 3
)

func main() {
	arr := [][]int{
		{putTurtle, <0-3>, <3-5>},
		{turnRight},
		{forward, <2-4>},
		{putTurtle, 6, <0-2>},
		{forward, 3},
		{turnLeft},
		{forward, 2},
	}
	var turtle *Turtle
	for i := 0; i < len(arr); i++ {
		command := arr[i][0]
		switch command {
		case putTurtle:
			// turtle を上書きすると、元の亀を指す変数がなくなり、その亀は消える。
			turtle = NewTurtle(arr[i][1], arr[i][2])
		case forward:
			steps := arr[i][1]
			for j := 0; j < steps; j++ {
				turtle.前に進む()
			}
		case turnRight:
			turtle.右を向く()
		case turnLeft:
			turtle.左を向く()
		}
	}
}`,
  },
  goTwoDimensionalArray6: {
    title: '二次元スライス(6)',
    program: `package main

const (
	forward   = 0
	turnRight = 1
	turnLeft  = 2
)

func main() {
	commands := [][]int{
		{forward, forward, forward, forward},
		{forward, forward, turnRight, forward, forward},
		{turnLeft, forward, turnRight, forward},
	}
	turtles := make([]*Turtle, len(commands))
	for i := 0; i < len(commands); i++ {
		turtles[i] = NewTurtle(i, <0-3>)
	}
	for i := 0; i < len(commands); i++ {
		for _, command := range commands[i] {
			switch command {
			case forward:
				turtles[i].前に進む()
			case turnRight:
				turtles[i].右を向く()
			case turnLeft:
				turtles[i].左を向く()
			}
		}
	}
}`,
  },
  goThreeDimensionalArray1: {
    title: '三次元スライス(1)',
    program: `package main

func main() {
	a := [][][]int{
		{{<0-3>, 0}, {1, 1}, {0, 3}},
		{{5, <1-3>}, {2, 1}, {0, 4}},
	}
	turtles := make([]*Turtle, len(a))
	for i := 0; i < len(a); i++ {
		turtles[i] = NewTurtle(a[i][0][0], a[i][0][1])
		for j := 1; j < len(a[i]); j++ {
			c := a[i][j][1]
			switch a[i][j][0] {
			case 0:
				for k := 0; k < c; k++ {
					turtles[i].前に進む()
				}
			case 1:
				for k := 0; k < c; k++ {
					turtles[i].右を向く()
				}
			case 2:
				for k := 0; k < c; k++ {
					turtles[i].左を向く()
				}
			}
		}
	}
}`,
  },
  goThreeDimensionalArray2: {
    title: '三次元スライス(2)',
    program: `package main

const (
	forward = 0
	right   = 1
	left    = 2
)

func main() {
	// 要素の数が決まっている三次元の配列。
	arr := [3][3][2]int{
		{{<0-2>, 0}, {right, 1}, {forward, 1}},
		{{3, 1}, {forward, <2-4>}, {right, 2}},
		{{4, 5}, {left, 3}, {forward, 2}},
	}
	var turtles [3]*Turtle
	for i, plan := range arr {
		turtles[i] = NewTurtle(plan[0][0], plan[0][1])
		// plan[1:] は、plan の2番目から最後までの要素を並べたスライス。
		for _, cmd := range plan[1:] {
			times := cmd[1]
			switch cmd[0] {
			case forward:
				for k := 0; k < times; k++ {
					turtles[i].前に進む()
				}
			case right:
				for k := 0; k < times; k++ {
					turtles[i].右を向く()
				}
			case left:
				for k := 0; k < times; k++ {
					turtles[i].左を向く()
				}
			}
		}
	}
}`,
  },
  goThreeDimensionalArray3: {
    title: '三次元スライス(3)',
    program: `package main

const (
	forward   = 0
	turnRight = 1
	turnLeft  = 2
)

func main() {
	arr := [][][]int{
		{{<0-2>, 0}, {forward, forward, turnRight, forward}},
		{{<2-4>, 3}, {turnLeft, forward, forward}},
	}
	turtles := make([]*Turtle, len(arr))
	for i := 0; i < len(arr); i++ {
		turtles[i] = NewTurtle(arr[i][0][0], arr[i][0][1])
		for _, command := range arr[i][1] {
			switch command {
			case forward:
				turtles[i].前に進む()
			case turnRight:
				turtles[i].右を向く()
			case turnLeft:
				turtles[i].左を向く()
			}
		}
	}
}`,
  },
  goChallengeII8SelectedRowSum: {
    title: '選んだ行の合計',
    program: `package main

func main() {
	grid := [][]int{{1, 2}, {<1-3>, 2}}
	sum := 0
	for _, v := range grid[1] {
		sum += v
	}
	t := NewTurtle(sum, <1-6>)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
  goChallengeII8ColumnSum: {
    title: '列をたどる合計',
    program: `package main

func main() {
	grid := [][]int{{1, <1-3>}, {3, 1}}
	sum := 0
	for i := 0; i < len(grid); i++ {
		sum += grid[i][1]
	}
	t := NewTurtle(sum, <2-6>)
	t.前に進む()
	t.右を向く()
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
  goChallengeII8DiagonalComparison: {
    title: '対角の値を比べる',
    program: `package main

func main() {
	grid := [][]int{{1, <1-5>}, {<2-6>, 4}}
	x := grid[0][1]
	y := grid[1][0]
	t := NewTurtle(x, y)
	if grid[0][0] < grid[1][1] {
		t.右を向く()
	} else {
		t.左を向く()
	}
	t.前に進む()
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
  goChallengeII8MatrixDependency: {
    title: '書き換えたセルを使う',
    program: `package main

func main() {
	grid := [][]int{{<1-4>, <1-4>}, {3, 1}}
	grid[1][0] = grid[0][1] + 2
	x := grid[1][0]
	y := grid[0][0] + 1
	t := NewTurtle(x, y)
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.後に戻る()
	t.右を向く()
}`,
    generation: generation.exceptions,
  },
  goChallengeII8AliasedRow: {
    title: '同じ行を指すスライス',
    program: `package main

func main() {
	grid := [][]int{{1, <1-4>}, {3, <1-3>}}
	row := grid[0]
	row[0] = row[1] + 1
	x := grid[0][0]
	y := grid[1][1]
	t := NewTurtle(x, y)
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
  goChallengeII8LayerSelection: {
    title: '三次元スライスの層を選ぶ',
    program: `package main

func main() {
	layers := [][][]int{{{1, 2}}, {{<1-4>, <1-4>}}}
	layer := 0
	layer++
	x := layers[layer][0][0]
	y := layers[layer][0][1]
	t := NewTurtle(x, y)
	t.前に進む()
	t.右を向く()
	t.前に進む()
	t.左を向く()
}`,
    generation: generation.exceptions,
  },
  goChallengeII8ReplaceNestedRow: {
    title: '層の中の行を入れ替える',
    program: `package main

func main() {
	layers := [][][]int{{{1, <1-4>}}, {{<2-5>, 1}}}
	saved := layers[0][0]
	layers[0][0] = layers[1][0]
	x := layers[0][0][0]
	y := saved[1]
	t := NewTurtle(x, y)
	t.前に進む()
	t.左を向く()
	t.前に進む()
	t.後に戻る()
}`,
    generation: generation.exceptions,
  },
  goChallengeII8RaggedVolume: {
    title: '三次元の長さをたどる',
    program: `package main

func main() {
	layers := [][][]int{{{1}, {<1-3>}}, {{1}}}
	total := 0
	for _, layer := range layers {
		for _, row := range layer {
			for _, v := range row {
				total += v
			}
		}
	}
	t := NewTurtle(total, <1-6>)
	t.前に進む()
	t.左を向く()
	t.前に進む()
}`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
