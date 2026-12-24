// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeI6ThresholdBreak',
  'rustChallengeI6BreakBeforeAction',
  'rustChallengeI6InnerBreak',
  'rustChallengeI6SkippedSum',
  'rustChallengeI6ProgressBeforeContinue',
  'rustChallengeI6SkipThenStop',
  'rustChallengeI6GuardedExit',
  'rustChallengeI6OuterContinue',
  'rustChallengeI6MatchBreak',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('rustBreak1'),
    publishedRegular('rustBreak2'),
    publishedRegular('rustBreak4'),
    publishedRegular('rustBreakValue'),
    publishedRegular('rustBreakLabel'),
    publishedRegular('rustContinue1'),
    publishedRegular('rustContinue2'),
    publishedRegular('rustContinue3'),
    publishedRegular('rustContinue4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
