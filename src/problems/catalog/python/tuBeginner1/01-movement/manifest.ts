// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeI1LowBranch',
  'pythonChallengeI1BackwardStairs',
  'pythonChallengeI1TallGate',
  'pythonChallengeI1SideBump',
  'pythonChallengeI1CrossSign',
  'pythonChallengeI1HookTip',
  'pythonChallengeI1StairPause',
  'pythonChallengeI1FoldedPath',
  'pythonChallengeI1BothSides',
  'pythonChallengeI1InwardBackward',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('pythonStraight'),
    publishedRegular('pythonStraight2'),
    publishedRegular('pythonStepBack'),
    publishedRegular('pythonStepBack2'),
    publishedRegular('pythonTurnRight'),
    publishedRegular('pythonTurnRight2'),
    publishedRegular('pythonTurnLeftAndRight'),
    publishedRegular('pythonTurnLeftAndRight2'),
    publishedRegular('pythonTurnLeftAndRight3'),
    publishedRegular('pythonTurnLeftAndRight4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
