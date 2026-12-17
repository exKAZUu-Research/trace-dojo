// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI5OverlappingRanges',
  'zigChallengeI5DescendingCategories',
  'zigChallengeI5ComputedSelector',
  'zigChallengeI5GroupedState',
  'zigChallengeI5DefaultTransition',
  'zigChallengeI5NestedSelection',
  'zigChallengeI5StateCycle',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('zigElseIf1'),
    publishedRegular('zigElseIf2'),
    publishedRegular('zigElseIf3'),
    publishedRegular('zigElseIf4'),
    publishedRegular('zigSwitch1'),
    publishedRegular('zigSwitch2'),
    publishedRegular('zigSwitch3'),
    publishedRegular('zigSwitch4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
