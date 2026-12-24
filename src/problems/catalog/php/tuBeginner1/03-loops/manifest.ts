// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeI3StrideCounter',
  'phpChallengeI3ConsumedBudget',
  'phpChallengeI3MultiplicativeStop',
  'phpChallengeI3ChainedLoops',
  'phpChallengeI3ShrinkingLimit',
  'phpChallengeI3DecreaseFirst',
  'phpChallengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('phpWhile1'),
    publishedRegular('phpWhile2'),
    publishedRegular('phpWhile3'),
    publishedRegular('phpWhile4'),
    publishedRegular('phpFor1'),
    publishedRegular('phpFor2'),
    publishedRegular('phpFor3'),
    publishedRegular('phpFor4'),
    publishedRegular('phpFor5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
