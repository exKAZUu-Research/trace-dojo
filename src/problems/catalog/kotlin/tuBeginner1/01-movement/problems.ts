import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  kotlinStraight: {
    title: '線を描こう(1)',
    program: `fun main() {
    val 亀 = Turtle(<0-7>, <0-5>)
    亀.前に進む()
    亀.前に進む()
}`,
  },
  kotlinStepBack: {
    title: '線を描こう(2)',
    program: `fun main() {
    val 亀 = Turtle(<0-7>, <0-6>)
    亀.前に進む()
    亀.後に戻る()
}`,
  },
  kotlinStepBack2: {
    title: '線を描こう(3)',
    program: `fun main() {
    val 亀 = Turtle(<0-7>, <0-4>)
    亀.前に進む()
    亀.前に進む()
    亀.後に戻る()
    亀.前に進む()
    亀.前に進む()
}`,
  },
  kotlinTurnRight: {
    title: '線を描こう(4)',
    program: `fun main() {
    val 亀 = Turtle(<0-6>, <0-6>)
    亀.前に進む()
    亀.右を向く()
    亀.前に進む()
}`,
  },
  kotlinTurnLeftAndRight: {
    title: '線を描こう(5)',
    program: `fun main() {
    val 亀 = Turtle(<0-6>, <0-6>)
    亀.右を向く()
    亀.前に進む()
    亀.左を向く()
    亀.前に進む()
}`,
  },
  kotlinTurnLeftAndRight3: {
    title: '線を描こう(6)',
    program: `fun main() {
    val 亀 = Turtle(<0-5>, <0-6>)
    亀.右を向く()
    亀.前に進む()
    亀.左を向く()
    亀.前に進む()
    亀.右を向く()
    亀.前に進む()
}`,
  },
  kotlinChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-3>)
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.後に戻る()
    t.後に戻る()
    t.左を向く()
    t.前に進む()
    t.前に進む()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1BackwardEast: {
    title: '道順をたどろう(2)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-3>)
    t.前に進む()
    t.前に進む()
    t.左を向く()
    t.後に戻る()
    t.後に戻る()
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1OpenArch: {
    title: '道順をたどろう(3)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-4>)
    t.前に進む()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.左を向く()
    t.後に戻る()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1OffsetNotch: {
    title: '道順をたどろう(4)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-4>)
    t.前に進む()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1CrossbarRetreat: {
    title: '道順をたどろう(5)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-4>)
    t.右を向く()
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.後に戻る()
    t.後に戻る()
    t.後に戻る()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1ReverseHook: {
    title: '道順をたどろう(6)',
    program: `fun main() {
    val t = Turtle(<0-4>, <0-4>)
    t.前に進む()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.後に戻る()
    t.左を向く()
    t.前に進む()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1StairRollback: {
    title: '道順をたどろう(7)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-3>)
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.後に戻る()
    t.左を向く()
    t.前に進む()
    t.前に進む()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1BracketBranch: {
    title: '道順をたどろう(8)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-4>)
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.後に戻る()
    t.左を向く()
    t.後に戻る()
    t.右を向く()
    t.前に進む()
    t.右を向く()
    t.前に進む()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1OpposedArms: {
    title: '道順をたどろう(9)',
    program: `fun main() {
    val t = Turtle(<0-5>, <0-5>)
    t.前に進む()
    t.前に進む()
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.後に戻る()
    t.後に戻る()
    t.右を向く()
    t.右を向く()
    t.後に戻る()
    t.前に進む()
}`,
    generation: generation.basics,
  },
  kotlinChallengeI1BackwardCorner: {
    title: '道順をたどろう(10)',
    program: `fun main() {
    val t = Turtle(<0-3>, <0-4>)
    t.右を向く()
    t.前に進む()
    t.前に進む()
    t.左を向く()
    t.前に進む()
    t.前に進む()
    t.左を向く()
    t.後に戻る()
    t.右を向く()
    t.前に進む()
    t.左を向く()
    t.後に戻る()
}`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
