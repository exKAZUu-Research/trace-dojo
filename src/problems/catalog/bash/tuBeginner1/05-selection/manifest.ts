// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeI5OverlappingRanges',
  'bashChallengeI5ComputedSelector',
  'bashChallengeI5GroupedState',
  'bashChallengeI5DefaultTransition',
  'bashChallengeI5CaseSequence',
  'bashChallengeI5SwitchThenCondition',
  'bashChallengeI5NestedSelection',
  'bashChallengeI5StateCycle',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('bashElif1'),
    publishedRegular('bashElif2'),
    publishedRegular('bashElif3'),
    publishedRegular('bashElif4'),
    publishedRegular('bashCase1'),
    publishedRegular('bashCase2'),
    publishedRegular('bashCase3'),
    publishedRegular('bashCase4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
