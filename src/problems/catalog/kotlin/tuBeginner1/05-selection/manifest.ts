// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeI5OverlappingRanges',
  'kotlinChallengeI5DescendingCategories',
  'kotlinChallengeI5ComputedSelector',
  'kotlinChallengeI5GroupedState',
  'kotlinChallengeI5DefaultTransition',
  'kotlinChallengeI5CaseSequence',
  'kotlinChallengeI5SwitchThenCondition',
  'kotlinChallengeI5AssignmentPriority',
  'kotlinChallengeI5NestedSelection',
  'kotlinChallengeI5StateCycle',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: 'else if と when',
  problems,
  main: [
    publishedRegular('kotlinElseIf1'),
    publishedRegular('kotlinElseIf2'),
    publishedRegular('kotlinElseIf3'),
    publishedRegular('kotlinElseIf5'),
    publishedRegular('kotlinSwitch1'),
    publishedRegular('kotlinSwitch2'),
    publishedRegular('kotlinSwitch3'),
    publishedRegular('kotlinSwitch5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
