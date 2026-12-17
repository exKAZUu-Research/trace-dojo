import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonStraight: {
    title: '線を描こう(1)',
    program: `亀 = Turtle(<0-3>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()`,
  },
  pythonStraight2: {
    title: '線を描こう(2)',
    program: `亀 = Turtle(<0-2>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()`,
  },
  pythonStepBack: {
    title: '線を描こう(3)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()`,
  },
  pythonStepBack2: {
    title: '線を描こう(4)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()`,
  },
  pythonTurnRight: {
    title: '線を描こう(5)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()`,
  },
  pythonTurnRight2: {
    title: '線を描こう(6)',
    program: `亀 = Turtle(<0-3>, <0-3>)
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()`,
  },
  pythonTurnLeftAndRight: {
    title: '線を描こう(7)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()`,
  },
  pythonTurnLeftAndRight2: {
    title: '線を描こう(8)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()`,
  },
  pythonTurnLeftAndRight3: {
    title: '線を描こう(9)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()`,
  },
  pythonTurnLeftAndRight4: {
    title: '線を描こう(10)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.後に戻る()`,
  },
  pythonChallengeI1LowBranch: {
    title: '道順をたどろう(1)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()
亀.左を向く()
亀.前に進む()
亀.前に進む()`,
    generation: generation.basics,
  },
  pythonChallengeI1BackwardStairs: {
    title: '道順をたどろう(2)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.左を向く()
亀.後に戻る()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.後に戻る()
亀.後に戻る()
亀.右を向く()
亀.前に進む()`,
    generation: generation.basics,
  },
  pythonChallengeI1TallGate: {
    title: '道順をたどろう(3)',
    program: `亀 = Turtle(<0-4>, <0-3>)
亀.前に進む()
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
亀.左を向く()
亀.後に戻る()
亀.後に戻る()
亀.右を向く()`,
    generation: generation.basics,
  },
  pythonChallengeI1SideBump: {
    title: '道順をたどろう(4)',
    program: `亀 = Turtle(<0-3>, <0-6>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()`,
    generation: generation.basics,
  },
  pythonChallengeI1CrossSign: {
    title: '道順をたどろう(5)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
亀.左を向く()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()
亀.前に進む()
亀.右を向く()`,
    generation: generation.basics,
  },
  pythonChallengeI1HookTip: {
    title: '道順をたどろう(6)',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.右を向く()`,
    generation: generation.basics,
  },
  pythonChallengeI1StairPause: {
    title: '道順をたどろう(7)',
    program: `亀 = Turtle(<0-4>, <0-5>)
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()`,
    generation: generation.basics,
  },
  pythonChallengeI1FoldedPath: {
    title: '道順をたどろう(8)',
    program: `亀 = Turtle(<0-4>, <0-5>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.後に戻る()`,
    generation: generation.basics,
  },
  pythonChallengeI1BothSides: {
    title: '道順をたどろう(9)',
    program: `亀 = Turtle(<0-4>, <0-6>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()
亀.前に進む()
亀.右を向く()`,
    generation: generation.basics,
  },
  pythonChallengeI1InwardBackward: {
    title: '道順をたどろう(10)',
    program: `亀 = Turtle(<0-5>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.後に戻る()
亀.後に戻る()
亀.右を向く()
亀.後に戻る()
亀.後に戻る()
亀.左を向く()
亀.前に進む()
亀.右を向く()`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
