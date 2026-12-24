// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeI1ForkReturn',
  'dartChallengeI1BackwardEast',
  'dartChallengeI1OpenArch',
  'dartChallengeI1OffsetNotch',
  'dartChallengeI1CrossbarRetreat',
  'dartChallengeI1StairRollback',
  'dartChallengeI1OpposedArms',
  'dartChallengeI1BackwardCorner',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('dartStraight'),
    publishedRegular('dartStepBack2'),
    publishedRegular('dartTurnRight2'),
    publishedRegular('dartTurnLeftAndRight'),
    publishedRegular('dartTurnAround'),
    publishedRegular('dartTurnLeftAndRight4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
