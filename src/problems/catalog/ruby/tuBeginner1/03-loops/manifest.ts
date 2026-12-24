// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeI3CountdownRetreat',
  'rubyChallengeI3StrideCounter',
  'rubyChallengeI3ConsumedBudget',
  'rubyChallengeI3DoublingCounter',
  'rubyChallengeI3SharedCounter',
  'rubyChallengeI3ClosingLimit',
  'rubyChallengeI3DecreaseFirst',
  'rubyChallengeI3RangeEach',
  'rubyChallengeI3EmptyRange',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('rubyWhile1'),
    publishedRegular('rubyWhile2'),
    publishedRegular('rubyUntil1'),
    publishedRegular('rubyUntil2'),
    publishedRegular('rubyTimes1'),
    publishedRegular('rubyTimes2'),
    publishedRegular('rubyUpto1'),
    publishedRegular('rubyUpto2'),
    publishedRegular('rubyDownto1'),
    publishedRegular('rubyDownto2'),
    publishedRegular('rubyStep1'),
    publishedRegular('rubyStep2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
