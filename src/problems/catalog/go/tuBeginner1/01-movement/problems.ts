import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  goStraight: {
    title: '線を描こう(1)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-7>, <0-4>)
	亀.前に進む()
	亀.前に進む()
	亀.前に進む()
}`,
  },
  goStepBack: {
    title: '線を描こう(2)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-7>, <0-5>)
	亀.前に進む()
	亀.前に進む()
	亀.後に戻る()
}`,
  },
  goTurnRight: {
    title: '線を描こう(3)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-4>, <0-7>)
	亀.右を向く()
	亀.前に進む()
	亀.前に進む()
	亀.前に進む()
}`,
  },
  goTurnLeftAndRight: {
    title: '線を描こう(4)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-5>, <0-5>)
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.左を向く()
	亀.前に進む()
}`,
  },
  goTurnAndStepBack: {
    title: '線を描こう(5)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-5>, <0-5>)
	亀.前に進む()
	亀.左を向く()
	亀.後に戻る()
}`,
  },
  goTurnAround: {
    title: '線を描こう(6)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-7>, <0-4>)
	亀.前に進む()
	亀.前に進む()
	亀.右を向く()
	亀.右を向く()
	亀.前に進む()
}`,
  },
  goChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-3>, <0-5>)
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.前に進む()
	亀.前に進む()
	亀.後に戻る()
	亀.後に戻る()
	亀.左を向く()
	亀.前に進む()
}`,
    generation: generation.basics,
  },
  goChallengeI1BackwardEast: {
    title: '道順をたどろう(2)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-4>, <0-5>)
	亀.左を向く()
	亀.後に戻る()
	亀.右を向く()
	亀.前に進む()
	亀.左を向く()
	亀.後に戻る()
	亀.後に戻る()
	亀.右を向く()
	亀.前に進む()
}`,
    generation: generation.basics,
  },
  goChallengeI1OpenArch: {
    title: '道順をたどろう(3)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-5>, <0-4>)
	亀.前に進む()
	亀.前に進む()
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.前に進む()
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.前に進む()
}`,
    generation: generation.basics,
  },
  goChallengeI1InwardSpiral: {
    title: '道順をたどろう(4)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-4>, <0-4>)
	亀.前に進む()
	亀.前に進む()
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.前に進む()
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
	亀.右を向く()
	亀.前に進む()
}`,
    generation: generation.basics,
  },
  goChallengeI1OpposedArms: {
    title: '道順をたどろう(5)',
    program: `package main

func main() {
	亀 := NewTurtle(<0-6>, <1-5>)
	亀.前に進む()
	亀.前に進む()
	亀.後に戻る()
	亀.右を向く()
	亀.右を向く()
	亀.前に進む()
	亀.前に進む()
	亀.左を向く()
	亀.前に進む()
}`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
