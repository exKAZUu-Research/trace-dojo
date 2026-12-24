// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeI1ForkReturn',
  'kotlinChallengeI1BackwardEast',
  'kotlinChallengeI1OpenArch',
  'kotlinChallengeI1OffsetNotch',
  'kotlinChallengeI1CrossbarRetreat',
  'kotlinChallengeI1ReverseHook',
  'kotlinChallengeI1StairRollback',
  'kotlinChallengeI1BracketBranch',
  'kotlinChallengeI1OpposedArms',
  'kotlinChallengeI1BackwardCorner',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('kotlinStraight'),
    publishedRegular('kotlinStepBack'),
    publishedRegular('kotlinStepBack2'),
    publishedRegular('kotlinTurnRight'),
    publishedRegular('kotlinTurnLeftAndRight'),
    publishedRegular('kotlinTurnLeftAndRight3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
