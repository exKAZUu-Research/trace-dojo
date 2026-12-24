// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeI1ForkReturn',
  'rubyChallengeI1BackwardStairs',
  'rubyChallengeI1Arch',
  'rubyChallengeI1CrossOwnLine',
  'rubyChallengeI1ThreeLefts',
  'rubyChallengeI1BackwardCorner',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('rubyStraight'),
    publishedRegular('rubyStepBack'),
    publishedRegular('rubyTurnRight'),
    publishedRegular('rubyTurnAround'),
    publishedRegular('rubyBackAfterTurn'),
    publishedRegular('rubyStairs'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
