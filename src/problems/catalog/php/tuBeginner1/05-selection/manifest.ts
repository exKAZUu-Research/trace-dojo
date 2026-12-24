// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeI5ComputedSelector',
  'phpChallengeI5MatchedAmount',
  'phpChallengeI5SwitchThenCondition',
  'phpChallengeI5NestedSelection',
  'phpChallengeI5StateCycle',
  'phpChallengeI5ChangedInBranch',
  'phpChallengeI5LoopInCase',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('phpElseif1'),
    publishedRegular('phpElseif2'),
    publishedRegular('phpElseif3'),
    publishedRegular('phpSwitch1'),
    publishedRegular('phpSwitch2'),
    publishedRegular('phpSwitch3'),
    publishedRegular('phpMatch1'),
    publishedRegular('phpMatch2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
