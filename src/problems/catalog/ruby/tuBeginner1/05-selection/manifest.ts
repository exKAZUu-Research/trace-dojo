// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeI5FirstMatchOnly',
  'rubyChallengeI5RemainderOfTotal',
  'rubyChallengeI5SharedWhen',
  'rubyChallengeI5RangeOfProduct',
  'rubyChallengeI5FallbackState',
  'rubyChallengeI5TwoActionsInWhen',
  'rubyChallengeI5CaseThenIf',
  'rubyChallengeI5IfInsideWhen',
  'rubyChallengeI5StateCycle',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('rubyElsif1'),
    publishedRegular('rubyElsif2'),
    publishedRegular('rubyElsif3'),
    publishedRegular('rubyElsif4'),
    publishedRegular('rubyCase1'),
    publishedRegular('rubyCase2'),
    publishedRegular('rubyCase3'),
    publishedRegular('rubyCase4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
