// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI4EmptyInnerPass',
  'zigChallengeI4GridAccumulator',
  'zigChallengeI4UpdatedCondition',
  'zigChallengeI4IndependentConditions',
  'zigChallengeI4NestedConditions',
  'zigChallengeI4BranchAssignment',
  'zigChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('zigDoubleLoop1'),
    publishedRegular('zigDoubleLoop2'),
    publishedRegular('zigDoubleLoop3'),
    publishedRegular('zigDoubleLoop4'),
    publishedRegular('zigIf1'),
    publishedRegular('zigIf2'),
    publishedRegular('zigIf3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
