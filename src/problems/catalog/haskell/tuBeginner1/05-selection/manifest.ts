// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeI5OverlappingRanges',
  'haskellChallengeI5DescendingCategories',
  'haskellChallengeI5ComputedSelector',
  'haskellChallengeI5WhereSelector',
  'haskellChallengeI5NestedSelection',
  'haskellChallengeI5CaseThenCondition',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: 'ガードとcase',
  problems,
  main: [
    publishedRegular('haskellGuard'),
    publishedRegular('haskellGuardMod'),
    publishedRegular('haskellGuardValue'),
    publishedRegular('haskellCase'),
    publishedRegular('haskellCaseMod'),
    publishedRegular('haskellCaseBlock'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
