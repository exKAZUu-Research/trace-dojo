// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeI6ThresholdBreak',
  'bashChallengeI6BreakAfterAction',
  'bashChallengeI6InnerBreak',
  'bashChallengeI6SkippedSum',
  'bashChallengeI6SkipThenStop',
  'bashChallengeI6GuardedExit',
  'bashChallengeI6SwitchAndLoopExit',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('bashBreak1'),
    publishedRegular('bashBreak2'),
    publishedRegular('bashBreak3'),
    publishedRegular('bashBreak4'),
    publishedRegular('bashContinue1'),
    publishedRegular('bashContinue2'),
    publishedRegular('bashContinue3'),
    publishedRegular('bashContinue4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
