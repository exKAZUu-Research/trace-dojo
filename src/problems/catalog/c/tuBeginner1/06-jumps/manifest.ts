// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeI6ThresholdBreak',
  'cChallengeI6BreakBeforeAction',
  'cChallengeI6InnerBreak',
  'cChallengeI6SkippedSum',
  'cChallengeI6ProgressBeforeContinue',
  'cChallengeI6SkipThenStop',
  'cChallengeI6GuardedExit',
  'cChallengeI6InnerContinue',
  'cChallengeI6SwitchAndLoopExit',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('cBreak1'),
    publishedRegular('cBreak2'),
    publishedRegular('cBreak4'),
    publishedRegular('cBreak5'),
    publishedRegular('cFlaggedBreak'),
    publishedRegular('cContinue1'),
    publishedRegular('cContinue2'),
    publishedRegular('cContinue3'),
    publishedRegular('cContinue4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
