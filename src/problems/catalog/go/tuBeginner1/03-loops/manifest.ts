import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeI3StrideCounter',
  'goChallengeI3ConsumedBudget',
  'goChallengeI3MultiplicativeStop',
  'goChallengeI3ChainedLoops',
  'goChallengeI3ShrinkingLimit',
  'goChallengeI3RemainderOrigin',
  'goChallengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('goWhile1'),
    publishedRegular('goWhile2'),
    publishedRegular('goWhile3'),
    publishedRegular('goWhile4'),
    publishedRegular('goWhile5'),
    publishedRegular('goFor1'),
    publishedRegular('goFor2'),
    publishedRegular('goFor4'),
    publishedRegular('goFor5'),
    publishedRegular('goFor6'),
    publishedRegular('goFor7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
