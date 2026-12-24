import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cStraight: {
    title: '線を描こう(1)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-7>, <0-4>);
  前に進む(亀);
  前に進む(亀);
  前に進む(亀);
  return 0;
}`,
  },
  cStepBack: {
    title: '線を描こう(2)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-7>, <0-5>);
  前に進む(亀);
  前に進む(亀);
  後に戻る(亀);
  return 0;
}`,
  },
  cTurnRight: {
    title: '線を描こう(3)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-4>, <0-7>);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  前に進む(亀);
  return 0;
}`,
  },
  cTurnLeftAndRight: {
    title: '線を描こう(4)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-5>, <0-5>);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  左を向く(亀);
  前に進む(亀);
  return 0;
}`,
  },
  cTurnAndStepBack: {
    title: '線を描こう(5)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-5>, <0-5>);
  前に進む(亀);
  左を向く(亀);
  後に戻る(亀);
  return 0;
}`,
  },
  cChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-3>, <0-5>);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  前に進む(亀);
  後に戻る(亀);
  後に戻る(亀);
  左を向く(亀);
  前に進む(亀);
  return 0;
}`,
    generation: generation.basics,
  },
  cChallengeI1BackwardEast: {
    title: '道順をたどろう(2)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-4>, <0-5>);
  左を向く(亀);
  後に戻る(亀);
  右を向く(亀);
  前に進む(亀);
  左を向く(亀);
  後に戻る(亀);
  後に戻る(亀);
  右を向く(亀);
  前に進む(亀);
  return 0;
}`,
    generation: generation.basics,
  },
  cChallengeI1OpenArch: {
    title: '道順をたどろう(3)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-5>, <0-4>);
  前に進む(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  return 0;
}`,
    generation: generation.basics,
  },
  cChallengeI1OffsetNotch: {
    title: '道順をたどろう(4)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-5>, <0-4>);
  前に進む(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  左を向く(亀);
  前に進む(亀);
  左を向く(亀);
  前に進む(亀);
  return 0;
}`,
    generation: generation.basics,
  },
  cChallengeI1InwardSpiral: {
    title: '道順をたどろう(5)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-4>, <0-4>);
  前に進む(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  return 0;
}`,
    generation: generation.basics,
  },
  cChallengeI1OpposedArms: {
    title: '道順をたどろう(6)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-6>, <1-5>);
  前に進む(亀);
  前に進む(亀);
  後に戻る(亀);
  右を向く(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  左を向く(亀);
  前に進む(亀);
  return 0;
}`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
