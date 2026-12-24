// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeI4InnerCountdown',
  'typescriptChallengeI4EmptyInnerPass',
  'typescriptChallengeI4GridAccumulator',
  'typescriptChallengeI4InnerAlternation',
  'typescriptChallengeI4DependentStart',
  'typescriptChallengeI4UpdatedCondition',
  'typescriptChallengeI4IndependentConditions',
  'typescriptChallengeI4NestedConditions',
  'typescriptChallengeI4BranchAssignment',
  'typescriptChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('typescriptDoubleLoop1'),
    publishedRegular('typescriptDoubleLoop2'),
    publishedRegular('typescriptDoubleLoop3'),
    publishedRegular('typescriptDoubleLoop4'),
    publishedRegular('typescriptDoubleLoop5'),
    publishedRegular('typescriptIf1'),
    publishedRegular('typescriptIf2'),
    publishedRegular('typescriptIf3'),
    publishedRegular('typescriptIf4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
