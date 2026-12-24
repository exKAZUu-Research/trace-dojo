// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeI4DependentStart',
  'rustChallengeI4GridAccumulator',
  'rustChallengeI4UpdatedCondition',
  'rustChallengeI4IndependentConditions',
  'rustChallengeI4NestedConditions',
  'rustChallengeI4BranchAssignment',
  'rustChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('rustDoubleLoop1'),
    publishedRegular('rustDoubleLoop3'),
    publishedRegular('rustDoubleLoop4'),
    publishedRegular('rustDoubleLoop5'),
    publishedRegular('rustIf1'),
    publishedRegular('rustIf3'),
    publishedRegular('rustIfValue'),
    publishedRegular('rustIf5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
