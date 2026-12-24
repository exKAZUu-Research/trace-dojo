// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeI5OverlappingRanges',
  'dartChallengeI5ComputedSelector',
  'dartChallengeI5GroupedState',
  'dartChallengeI5CaseSequence',
  'dartChallengeI5SwitchThenCondition',
  'dartChallengeI5NestedSelection',
  'dartChallengeI5StateCycle',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('dartElseIf1'),
    publishedRegular('dartElseIf2'),
    publishedRegular('dartElseIf3'),
    publishedRegular('dartSwitch2'),
    publishedRegular('dartSwitch1'),
    publishedRegular('dartSwitch5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
