// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeI4GridAccumulator',
  'phpChallengeI4ComparedCounters',
  'phpChallengeI4UpdatedCondition',
  'phpChallengeI4IndependentConditions',
  'phpChallengeI4NestedConditions',
  'phpChallengeI4BranchAssignment',
  'phpChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('phpDoubleLoop1'),
    publishedRegular('phpDoubleLoop2'),
    publishedRegular('phpDoubleLoop3'),
    publishedRegular('phpDoubleLoop4'),
    publishedRegular('phpIf1'),
    publishedRegular('phpIf2'),
    publishedRegular('phpIf3'),
    publishedRegular('phpIf4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
