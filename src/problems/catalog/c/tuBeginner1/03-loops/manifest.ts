// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeI3StrideCounter',
  'cChallengeI3ConsumedBudget',
  'cChallengeI3MultiplicativeStop',
  'cChallengeI3ChainedLoops',
  'cChallengeI3ShrinkingLimit',
  'cChallengeI3RemainderOrigin',
  'cChallengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('cWhile1'),
    publishedRegular('cWhile2'),
    publishedRegular('cWhile3'),
    publishedRegular('cWhile4'),
    publishedRegular('cWhile5'),
    publishedRegular('cFor1'),
    publishedRegular('cFor2'),
    publishedRegular('cFor4'),
    publishedRegular('cFor5'),
    publishedRegular('cFor6'),
    publishedRegular('cFor7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
