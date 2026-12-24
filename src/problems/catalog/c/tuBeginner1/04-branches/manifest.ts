// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeI4InnerCountdown',
  'cChallengeI4EmptyInnerPass',
  'cChallengeI4GridAccumulator',
  'cChallengeI4DependentStart',
  'cChallengeI4UpdatedCondition',
  'cChallengeI4IndependentConditions',
  'cChallengeI4NestedConditions',
  'cChallengeI4BranchAssignment',
  'cChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('cDoubleLoop1'),
    publishedRegular('cDoubleLoop3'),
    publishedRegular('cDoubleLoop4'),
    publishedRegular('cDoubleLoop5'),
    publishedRegular('cIf1'),
    publishedRegular('cIf2'),
    publishedRegular('cIf3'),
    publishedRegular('cIf5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
