// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeI4GridAccumulator',
  'dartChallengeI4DependentStart',
  'dartChallengeI4UpdatedCondition',
  'dartChallengeI4IndependentConditions',
  'dartChallengeI4NestedConditions',
  'dartChallengeI4BranchAssignment',
  'dartChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('dartDoubleLoop1'),
    publishedRegular('dartDoubleLoop3'),
    publishedRegular('dartDoubleLoop4'),
    publishedRegular('dartDoubleLoop5'),
    publishedRegular('dartIf1'),
    publishedRegular('dartIf3'),
    publishedRegular('dartIf5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
