import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptStraight: {
    title: '線を描こう(1)',
    program: `const 亀 = new Turtle(<0-7>, <0-5>);
亀.前に進む();
亀.前に進む();`,
  },
  typescriptStepBack: {
    title: '線を描こう(2)',
    program: `const 亀 = new Turtle(<0-7>, <0-6>);
亀.前に進む();
亀.後に戻る();`,
  },
  typescriptTurnOnTheWay: {
    title: '線を描こう(3)',
    program: `const 亀 = new Turtle(<0-6>, <0-6>);
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  typescriptTurnLeft: {
    title: '線を描こう(4)',
    program: `const 亀 = new Turtle(<0-6>, <0-6>);
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
  },
  typescriptStairs: {
    title: '線を描こう(5)',
    program: `const 亀 = new Turtle(<0-5>, <0-6>);
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  typescriptBackAfterTurns: {
    title: '線を描こう(6)',
    program: `const 亀 = new Turtle(<0-5>, <0-3>);
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.後に戻る();`,
  },
  typescriptChallengeI1LowBranch: {
    title: '道順をたどろう(1)',
    program: `const 亀 = new Turtle(<0-4>, <0-4>);
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.後に戻る();
亀.後に戻る();
亀.左を向く();
亀.前に進む();
亀.前に進む();`,
    generation: generation.basics,
  },
  typescriptChallengeI1BackwardStairs: {
    title: '道順をたどろう(2)',
    program: `const 亀 = new Turtle(<0-4>, <0-4>);
亀.前に進む();
亀.左を向く();
亀.後に戻る();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.後に戻る();
亀.後に戻る();
亀.右を向く();
亀.前に進む();`,
    generation: generation.basics,
  },
  typescriptChallengeI1TallGate: {
    title: '道順をたどろう(3)',
    program: `const 亀 = new Turtle(<0-4>, <0-3>);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.後に戻る();
亀.後に戻る();
亀.右を向く();`,
    generation: generation.basics,
  },
  typescriptChallengeI1SideBump: {
    title: '道順をたどろう(4)',
    program: `const 亀 = new Turtle(<0-3>, <0-6>);
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
    generation: generation.basics,
  },
  typescriptChallengeI1CrossSign: {
    title: '道順をたどろう(5)',
    program: `const 亀 = new Turtle(<0-4>, <0-4>);
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.後に戻る();
亀.左を向く();
亀.前に進む();
亀.後に戻る();
亀.後に戻る();
亀.前に進む();
亀.右を向く();`,
    generation: generation.basics,
  },
  typescriptChallengeI1HookTip: {
    title: '道順をたどろう(6)',
    program: `const 亀 = new Turtle(<0-4>, <0-4>);
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.右を向く();`,
    generation: generation.basics,
  },
  typescriptChallengeI1StairPause: {
    title: '道順をたどろう(7)',
    program: `const 亀 = new Turtle(<0-4>, <0-5>);
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.後に戻る();
亀.後に戻る();`,
    generation: generation.basics,
  },
  typescriptChallengeI1FoldedPath: {
    title: '道順をたどろう(8)',
    program: `const 亀 = new Turtle(<0-4>, <0-5>);
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.後に戻る();`,
    generation: generation.basics,
  },
  typescriptChallengeI1InwardBackward: {
    title: '道順をたどろう(9)',
    program: `const 亀 = new Turtle(<0-5>, <0-4>);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.左を向く();
亀.後に戻る();
亀.後に戻る();
亀.右を向く();
亀.後に戻る();
亀.後に戻る();
亀.左を向く();
亀.前に進む();
亀.右を向く();`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
