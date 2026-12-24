import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartStraight: {
    title: '線を描こう(1)',
    program: `void main() {
  final t = Turtle(<0-7>, <0-4>);
  t.forward(); // 前に進む
  t.forward(); // 前に進む
  t.forward(); // 前に進む
}`,
  },
  dartStepBack2: {
    title: '線を描こう(2)',
    program: `void main() {
  final t = Turtle(<0-7>, <0-4>);
  t.forward(); // 前に進む
  t.forward(); // 前に進む
  t.backward(); // 後に戻る
  t.forward(); // 前に進む
  t.forward(); // 前に進む
}`,
  },
  dartTurnRight2: {
    title: '線を描こう(3)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  t.forward(); // 前に進む
  t.forward(); // 前に進む
  t.turnRight(); // 右を向く
  t.forward(); // 前に進む
  t.forward(); // 前に進む
}`,
  },
  dartTurnLeftAndRight: {
    title: '線を描こう(4)',
    program: `void main() {
  final t = Turtle(<0-6>, <0-6>);
  t.turnRight(); // 右を向く
  t.forward(); // 前に進む
  t.turnLeft(); // 左を向く
  t.forward(); // 前に進む
}`,
  },
  dartTurnAround: {
    title: '線を描こう(5)',
    program: `void main() {
  final t = Turtle(<0-7>, <2-6>);
  t.forward();
  t.turnLeft();
  t.turnLeft();
  t.forward();
  t.forward();
  t.forward();
}`,
  },
  dartTurnLeftAndRight4: {
    title: '線を描こう(6)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-3>);
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.turnLeft();
  t.forward();
  t.forward();
}`,
  },
  dartChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-3>);
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.backward();
  t.backward();
  t.turnLeft();
  t.forward();
  t.forward();
}`,
    generation: generation.basics,
  },
  dartChallengeI1BackwardEast: {
    title: '道順をたどろう(2)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-3>);
  t.forward();
  t.forward();
  t.turnLeft();
  t.backward();
  t.backward();
  t.turnRight();
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.basics,
  },
  dartChallengeI1OpenArch: {
    title: '道順をたどろう(3)',
    program: `void main() {
  final t = Turtle(<0-5>, <2-4>);
  t.forward();
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.turnLeft();
  t.backward();
  t.backward();
}`,
    generation: generation.basics,
  },
  dartChallengeI1OffsetNotch: {
    title: '道順をたどろう(4)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-4>);
  t.forward();
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.turnRight();
  t.forward();
  t.turnLeft();
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.basics,
  },
  dartChallengeI1CrossbarRetreat: {
    title: '道順をたどろう(5)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-3>);
  t.turnRight();
  t.forward();
  t.turnLeft();
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.backward();
  t.backward();
  t.backward();
  t.turnLeft();
  t.forward();
  t.forward();
}`,
    generation: generation.basics,
  },
  dartChallengeI1StairRollback: {
    title: '道順をたどろう(6)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-3>);
  t.forward();
  t.turnRight();
  t.forward();
  t.turnLeft();
  t.forward();
  t.turnRight();
  t.forward();
  t.backward();
  t.turnLeft();
  t.forward();
  t.forward();
}`,
    generation: generation.basics,
  },
  dartChallengeI1OpposedArms: {
    title: '道順をたどろう(7)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.backward();
  t.backward();
  t.turnRight();
  t.turnRight();
  t.backward();
  t.forward();
}`,
    generation: generation.basics,
  },
  dartChallengeI1BackwardCorner: {
    title: '道順をたどろう(8)',
    program: `void main() {
  final t = Turtle(<0-3>, <0-4>);
  t.turnRight();
  t.forward();
  t.forward();
  t.turnLeft();
  t.forward();
  t.forward();
  t.turnLeft();
  t.backward();
  t.turnRight();
  t.forward();
  t.turnLeft();
  t.backward();
}`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
