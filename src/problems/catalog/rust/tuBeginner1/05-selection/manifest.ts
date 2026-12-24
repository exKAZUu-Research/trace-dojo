// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeI5OverlappingRanges',
  'rustChallengeI5DescendingCategories',
  'rustChallengeI5ComputedSelector',
  'rustChallengeI5NestedSelection',
  'rustChallengeI5StateCycle',
  'rustChallengeI5ExhaustiveBool',
  'rustChallengeI5MatchGuard',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: 'else if と match',
  problems,
  main: [
    publishedRegular('rustElseIf1'),
    publishedRegular('rustElseIf5'),
    publishedRegular('rustElseIfValue'),
    publishedRegular('rustSwitch1'),
    publishedRegular('rustSwitch2'),
    publishedRegular('rustMatchRange'),
    publishedRegular('rustMatchBlock'),
    publishedRegular('rustMatchValue'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
