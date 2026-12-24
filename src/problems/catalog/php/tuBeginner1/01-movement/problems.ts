import { generation } from '../../../java/selectors';

export const problems = {
  phpStraight: {
    title: '線を描こう(1)',
    program: `<?php
$亀 = new Turtle(<0-3>, <0-3>);
$亀->前に進む();
$亀->前に進む();`,
  },
  phpStepBack: {
    title: '線を描こう(2)',
    program: `<?php
$亀 = new Turtle(<1-4>, <0-3>);
$亀->前に進む();
$亀->前に進む();
$亀->後に戻る();`,
  },
  phpTurnRight: {
    title: '線を描こう(3)',
    program: `<?php
$亀 = new Turtle(<0-4>, <0-4>);
$亀->前に進む();
$亀->右を向く();
$亀->前に進む();`,
  },
  phpTurnLeftStepBack: {
    title: '線を描こう(4)',
    program: `<?php
$亀 = new Turtle(<0-4>, <0-4>);
$亀->前に進む();
$亀->左を向く();
$亀->後に戻る();
$亀->後に戻る();`,
  },
  phpStairs: {
    title: '線を描こう(5)',
    program: `<?php
$亀 = new Turtle(<0-4>, <0-4>);
$亀->右を向く();
$亀->前に進む();
$亀->左を向く();
$亀->前に進む();
$亀->右を向く();
$亀->前に進む();`,
  },
  phpTurnAround: {
    title: '線を描こう(6)',
    program: `<?php
$亀 = new Turtle(<1-5>, <2-4>);
$亀->前に進む();
$亀->前に進む();
$亀->右を向く();
$亀->右を向く();
$亀->前に進む();
$亀->前に進む();
$亀->前に進む();
$亀->前に進む();`,
  },
  phpChallengeI1ForkReturn: {
    generation: generation.basics,
    title: '道順をたどろう(1)',
    program: `<?php
$t = new Turtle(<0-4>, <0-3>);
$t->前に進む();
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->前に進む();
$t->後に戻る();
$t->後に戻る();
$t->左を向く();
$t->前に進む();
$t->前に進む();`,
  },
  phpChallengeI1BackwardCorner: {
    generation: generation.basics,
    title: '道順をたどろう(2)',
    program: `<?php
$t = new Turtle(<0-3>, <1-4>);
$t->右を向く();
$t->前に進む();
$t->左を向く();
$t->後に戻る();
$t->左を向く();
$t->後に戻る();
$t->後に戻る();
$t->右を向く();
$t->前に進む();
$t->前に進む();
$t->前に進む();`,
  },
  phpChallengeI1Enclosure: {
    generation: generation.basics,
    title: '道順をたどろう(3)',
    program: `<?php
$t = new Turtle(<2-5>, <0-4>);
$t->前に進む();
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI1Crossing: {
    generation: generation.basics,
    title: '道順をたどろう(4)',
    program: `<?php
$t = new Turtle(<1-4>, <0-3>);
$t->前に進む();
$t->前に進む();
$t->前に進む();
$t->後に戻る();
$t->後に戻る();
$t->左を向く();
$t->前に進む();
$t->後に戻る();
$t->後に戻る();
$t->後に戻る();
$t->右を向く();`,
  },
  phpChallengeI1OpposedArms: {
    generation: generation.basics,
    title: '道順をたどろう(5)',
    program: `<?php
$t = new Turtle(<0-4>, <1-4>);
$t->前に進む();
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->前に進む();
$t->右を向く();
$t->右を向く();
$t->前に進む();
$t->左を向く();
$t->左を向く();
$t->左を向く();
$t->後に戻る();
$t->後に戻る();`,
  },
  phpChallengeI1ReverseHook: {
    generation: generation.basics,
    title: '道順をたどろう(6)',
    program: `<?php
$t = new Turtle(<0-3>, <0-4>);
$t->前に進む();
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->前に進む();
$t->後に戻る();
$t->左を向く();
$t->前に進む();`,
  },
} as const;
