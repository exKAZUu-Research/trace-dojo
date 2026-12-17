import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  zigStraight: {
    title: '線を描こう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, <0-4>);
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"前に進む"();
}`,
  },
  zigStepBack: {
    title: '線を描こう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, <0-5>);
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"後に戻る"();
}`,
  },
  zigTurnRight: {
    title: '線を描こう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-6>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
}`,
  },
  zigTurnLeftAndRight: {
    title: '線を描こう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<1-7>, <0-5>);
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
  },
  zigStairs: {
    title: '線を描こう(5)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
  },
  zigTurnAround: {
    title: '線を描こう(6)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-7>, <3-7>);
    t.@"右を向く"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"後に戻る"();
}`,
  },
  zigSidewaysBack: {
    title: '線を描こう(7)',
    program: `pub fn main() void {
    const t = Turtle.init(<2-7>, <0-5>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"後に戻る"();
    t.@"後に戻る"();
    t.@"左を向く"();
}`,
  },
  zigChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-5>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"後に戻る"();
    t.@"後に戻る"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.basics,
  },
  zigChallengeI1BackwardEast: {
    title: '道順をたどろう(2)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-5>);
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"後に戻る"();
    t.@"後に戻る"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.basics,
  },
  zigChallengeI1OpenArch: {
    title: '道順をたどろう(3)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-6>);
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"後に戻る"();
    t.@"後に戻る"();
}`,
    generation: generation.basics,
  },
  zigChallengeI1OffsetNotch: {
    title: '道順をたどろう(4)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-4>, <0-4>);
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.basics,
  },
  zigChallengeI1ReverseHook: {
    title: '道順をたどろう(5)',
    program: `pub fn main() void {
    const t = Turtle.init(<0-5>, <0-4>);
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"後に戻る"();
    t.@"左を向く"();
    t.@"前に進む"();
}`,
    generation: generation.basics,
  },
  zigChallengeI1OpposedArms: {
    title: '道順をたどろう(6)',
    program: `pub fn main() void {
    const t = Turtle.init(<2-5>, <0-6>);
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"後に戻る"();
    t.@"後に戻る"();
    t.@"右を向く"();
    t.@"右を向く"();
    t.@"前に進む"();
}`,
    generation: generation.basics,
  },
  zigChallengeI1BackwardCorner: {
    title: '道順をたどろう(7)',
    program: `pub fn main() void {
    const t = Turtle.init(<1-5>, <0-4>);
    t.@"右を向く"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"前に進む"();
    t.@"前に進む"();
    t.@"左を向く"();
    t.@"後に戻る"();
    t.@"右を向く"();
    t.@"後に戻る"();
}`,
    generation: generation.basics,
  },
} as const satisfies Record<string, Problem>;
