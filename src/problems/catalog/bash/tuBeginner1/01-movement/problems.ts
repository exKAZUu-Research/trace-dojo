import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashStraight: {
    title: '線を描こう(1)',
    program: `turtle_new t <0-7> <0-4>
前に進む "$t"
前に進む "$t"
前に進む "$t"`,
  },
  bashStepBack: {
    title: '線を描こう(2)',
    program: `turtle_new t <0-7> <0-4>
前に進む "$t"
前に進む "$t"
前に進む "$t"
後に戻る "$t"
後に戻る "$t"`,
  },
  bashTurnRight: {
    title: '線を描こう(3)',
    program: `turtle_new t <0-5> <0-5>
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
前に進む "$t"`,
  },
  bashTurnAround: {
    title: '線を描こう(4)',
    program: `turtle_new t <0-7> <2-7>
左を向く "$t"
左を向く "$t"
前に進む "$t"
前に進む "$t"`,
  },
  bashBackAfterTurn: {
    title: '線を描こう(5)',
    program: `turtle_new t <0-5> <0-6>
前に進む "$t"
左を向く "$t"
後に戻る "$t"
後に戻る "$t"`,
  },
  bashStairs: {
    title: '線を描こう(6)',
    program: `turtle_new t <0-5> <0-5>
右を向く "$t"
前に進む "$t"
左を向く "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
  },
  bashChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `turtle_new t <0-5> <0-3>
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
前に進む "$t"
後に戻る "$t"
後に戻る "$t"
左を向く "$t"
前に進む "$t"
前に進む "$t"`,
    generation: generation.basics,
  },
  bashChallengeI1BackwardEast: {
    title: '道順をたどろう(2)',
    program: `turtle_new t <0-4> <0-4>
前に進む "$t"
前に進む "$t"
左を向く "$t"
後に戻る "$t"
後に戻る "$t"
右を向く "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.basics,
  },
  bashChallengeI1OpenArch: {
    title: '道順をたどろう(3)',
    program: `turtle_new t <0-4> <0-4>
前に進む "$t"
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
左を向く "$t"
後に戻る "$t"
後に戻る "$t"`,
    generation: generation.basics,
  },
  bashChallengeI1OffsetNotch: {
    title: '道順をたどろう(4)',
    program: `turtle_new t <0-5> <0-4>
前に進む "$t"
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
左を向く "$t"
前に進む "$t"
左を向く "$t"
前に進む "$t"`,
    generation: generation.basics,
  },
  bashChallengeI1CrossbarRetreat: {
    title: '道順をたどろう(5)',
    program: `turtle_new t <0-4> <0-3>
右を向く "$t"
前に進む "$t"
左を向く "$t"
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
前に進む "$t"
後に戻る "$t"
後に戻る "$t"
後に戻る "$t"
左を向く "$t"
前に進む "$t"
前に進む "$t"`,
    generation: generation.basics,
  },
  bashChallengeI1OpposedArms: {
    title: '道順をたどろう(6)',
    program: `turtle_new t <0-4> <0-5>
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
前に進む "$t"
後に戻る "$t"
右を向く "$t"
右を向く "$t"
後に戻る "$t"
後に戻る "$t"
前に進む "$t"`,
    generation: generation.basics,
  },
  bashChallengeI1BackwardCorner: {
    title: '道順をたどろう(7)',
    program: `turtle_new t <0-3> <0-5>
右を向く "$t"
前に進む "$t"
前に進む "$t"
左を向く "$t"
前に進む "$t"
左を向く "$t"
後に戻る "$t"
右を向く "$t"
前に進む "$t"
左を向く "$t"
後に戻る "$t"`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
