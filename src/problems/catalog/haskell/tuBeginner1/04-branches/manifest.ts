// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeI4InnerCountdown',
  'haskellChallengeI4EmptyInnerPass',
  'haskellChallengeI4DependentStart',
  'haskellChallengeI4UpdatedCondition',
  'haskellChallengeI4NestedConditions',
  'haskellChallengeI4BranchValue',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '入れ子のforM_と条件分岐',
  problems,
  main: [
    publishedRegular('haskellNestedForM'),
    publishedRegular('haskellNestedForMShrinking'),
    publishedRegular('haskellNestedForMStairs'),
    publishedRegular('haskellWhen'),
    publishedRegular('haskellIfElse'),
    publishedRegular('haskellIfInNestedForM'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
