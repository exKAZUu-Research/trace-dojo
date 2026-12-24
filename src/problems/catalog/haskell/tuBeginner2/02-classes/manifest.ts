// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeII2UseOnce',
  'haskellChallengeII2OwnCounts',
  'haskellChallengeII2StoredTurtle',
  'haskellChallengeII2DoubledSteps',
  'haskellChallengeII2SwappedTurtle',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: 'データ型とレコード',
  problems,
  main: [
    publishedRegular('haskellRecord'),
    publishedRegular('haskellRecordTwoValues'),
    publishedRegular('haskellRecordUpdate'),
    publishedRegular('haskellMakeValue'),
    publishedRegular('haskellMakeValueFacing'),
    publishedRegular('haskellMakeValueDefault'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
