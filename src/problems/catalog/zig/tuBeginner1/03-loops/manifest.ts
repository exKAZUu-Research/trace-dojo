// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI3StrideCounter',
  'zigChallengeI3ConsumedBudget',
  'zigChallengeI3MultiplicativeStop',
  'zigChallengeI3ChainedLoops',
  'zigChallengeI3ShrinkingLimit',
  'zigChallengeI3PreupdatedBudget',
  'zigChallengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('zigWhile1'),
    publishedRegular('zigWhile2'),
    publishedRegular('zigWhile3'),
    publishedRegular('zigWhile4'),
    publishedRegular('zigFor1'),
    publishedRegular('zigFor2'),
    publishedRegular('zigFor3'),
    publishedRegular('zigFor4'),
    publishedRegular('zigFor5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
