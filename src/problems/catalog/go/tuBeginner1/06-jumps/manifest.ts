// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeI6ThresholdBreak',
  'goChallengeI6BreakBeforeAction',
  'goChallengeI6BreakAfterAction',
  'goChallengeI6InnerBreak',
  'goChallengeI6SkippedSum',
  'goChallengeI6ProgressBeforeContinue',
  'goChallengeI6SkipThenStop',
  'goChallengeI6GuardedExit',
  'goChallengeI6InnerContinue',
  'goChallengeI6SwitchAndLoopExit',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('goBreak1'),
    publishedRegular('goBreak2'),
    publishedRegular('goBreak4'),
    publishedRegular('goBreak5'),
    publishedRegular('goLabeledBreak'),
    publishedRegular('goContinue1'),
    publishedRegular('goContinue2'),
    publishedRegular('goContinue3'),
    publishedRegular('goContinue4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
