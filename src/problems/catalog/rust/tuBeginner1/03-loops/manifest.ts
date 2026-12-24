// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeI3StrideCounter',
  'rustChallengeI3ConsumedBudget',
  'rustChallengeI3MultiplicativeStop',
  'rustChallengeI3ChainedLoops',
  'rustChallengeI3ShrinkingLimit',
  'rustChallengeI3ZeroPassSection',
  'rustChallengeI3InclusiveRange',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('rustWhile1'),
    publishedRegular('rustWhile3'),
    publishedRegular('rustWhile5'),
    publishedRegular('rustWhileCountdown'),
    publishedRegular('rustFor1'),
    publishedRegular('rustFor5'),
    publishedRegular('rustFor6'),
    publishedRegular('rustFor7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
