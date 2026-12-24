import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustStraight: {
    title: '線を描こう(1)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-6>, <0-5>);
    亀.前に進む();
    亀.前に進む();
}`,
  },
  rustStepBack: {
    title: '線を描こう(2)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-6>, <0-6>);
    亀.前に進む();
    亀.後に戻る();
}`,
  },
  rustTurnRight: {
    title: '線を描こう(3)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-6>, <0-6>);
    亀.前に進む();
    亀.右を向く();
    亀.前に進む();
}`,
  },
  rustTurnLeftAndRight: {
    title: '線を描こう(4)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-6>, <0-6>);
    亀.右を向く();
    亀.前に進む();
    亀.左を向く();
    亀.前に進む();
}`,
  },
  rustTurnAround: {
    title: '線を描こう(5)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-7>, <1-5>);
    亀.前に進む();
    亀.前に進む();
    亀.左を向く();
    亀.左を向く();
    亀.前に進む();
}`,
  },
  rustTurnLeftAndRight3: {
    title: '線を描こう(6)',
    program: `fn main() {
    let mut 亀 = Turtle::new(<0-5>, <0-6>);
    亀.右を向く();
    亀.前に進む();
    亀.左を向く();
    亀.前に進む();
    亀.右を向く();
    亀.前に進む();
}`,
  },
  rustChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-3>);
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.前に進む();
    t.後に戻る();
    t.後に戻る();
    t.左を向く();
    t.前に進む();
    t.前に進む();
}`,
    generation: generation.basics,
  },
  rustChallengeI1BackwardEast: {
    title: '道順をたどろう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-3>);
    t.前に進む();
    t.前に進む();
    t.左を向く();
    t.後に戻る();
    t.後に戻る();
    t.右を向く();
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
}`,
    generation: generation.basics,
  },
  rustChallengeI1OpenArch: {
    title: '道順をたどろう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-3>);
    t.前に進む();
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.左を向く();
    t.後に戻る();
    t.後に戻る();
    t.後に戻る();
}`,
    generation: generation.basics,
  },
  rustChallengeI1OffsetNotch: {
    title: '道順をたどろう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-3>);
    t.前に進む();
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.左を向く();
    t.前に進む();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.basics,
  },
  rustChallengeI1ReverseHook: {
    title: '道順をたどろう(5)',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    t.前に進む();
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.後に戻る();
    t.左を向く();
    t.前に進む();
}`,
    generation: generation.basics,
  },
  rustChallengeI1OpposedArms: {
    title: '道順をたどろう(6)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-4>);
    t.前に進む();
    t.前に進む();
    t.右を向く();
    t.前に進む();
    t.前に進む();
    t.後に戻る();
    t.後に戻る();
    t.右を向く();
    t.右を向く();
    t.後に戻る();
    t.前に進む();
}`,
    generation: generation.basics,
  },
  rustChallengeI1BackwardCorner: {
    title: '道順をたどろう(7)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-4>);
    t.右を向く();
    t.前に進む();
    t.前に進む();
    t.左を向く();
    t.前に進む();
    t.前に進む();
    t.左を向く();
    t.後に戻る();
    t.右を向く();
    t.前に進む();
    t.左を向く();
    t.後に戻る();
}`,
    generation: generation.basics,
  },
} as const satisfies Record<string, Problem>;
