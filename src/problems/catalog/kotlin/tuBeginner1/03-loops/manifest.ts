import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeI3CountdownRetreat',
  'kotlinChallengeI3StrideCounter',
  'kotlinChallengeI3ConsumedBudget',
  'kotlinChallengeI3AccumulatedOrigin',
  'kotlinChallengeI3MultiplicativeStop',
  'kotlinChallengeI3ChainedLoops',
  'kotlinChallengeI3ShrinkingLimit',
  'kotlinChallengeI3PreupdatedBudget',
  'kotlinChallengeI3RemainderOrigin',
  'kotlinChallengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('kotlinWhile1'),
    publishedRegular('kotlinWhile2'),
    publishedRegular('kotlinWhile3'),
    publishedRegular('kotlinWhile4'),
    publishedRegular('kotlinWhile5'),
    publishedRegular('kotlinFor1'),
    publishedRegular('kotlinFor2'),
    publishedRegular('kotlinFor4'),
    publishedRegular('kotlinFor5'),
    publishedRegular('kotlinFor6'),
    publishedRegular('kotlinFor7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
