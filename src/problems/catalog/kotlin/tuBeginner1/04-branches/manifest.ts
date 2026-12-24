import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeI4InnerCountdown',
  'kotlinChallengeI4EmptyInnerPass',
  'kotlinChallengeI4GridAccumulator',
  'kotlinChallengeI4InnerAlternation',
  'kotlinChallengeI4DependentStart',
  'kotlinChallengeI4UpdatedCondition',
  'kotlinChallengeI4IndependentConditions',
  'kotlinChallengeI4NestedConditions',
  'kotlinChallengeI4BranchAssignment',
  'kotlinChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('kotlinDoubleLoop1'),
    publishedRegular('kotlinDoubleLoop3'),
    publishedRegular('kotlinDoubleLoop4'),
    publishedRegular('kotlinDoubleLoop5'),
    publishedRegular('kotlinIf1'),
    publishedRegular('kotlinIf3'),
    publishedRegular('kotlinIf5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
