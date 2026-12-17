import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeI4InnerCountdown',
  'goChallengeI4EmptyInnerPass',
  'goChallengeI4GridAccumulator',
  'goChallengeI4DependentStart',
  'goChallengeI4UpdatedCondition',
  'goChallengeI4IndependentConditions',
  'goChallengeI4NestedConditions',
  'goChallengeI4BranchAssignment',
  'goChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('goDoubleLoop1'),
    publishedRegular('goDoubleLoop3'),
    publishedRegular('goDoubleLoop4'),
    publishedRegular('goDoubleLoop5'),
    publishedRegular('goIf1'),
    publishedRegular('goIf2'),
    publishedRegular('goIf3'),
    publishedRegular('goIf5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
