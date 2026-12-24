// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeII6StoredDefault',
  'rustChallengeII6PartialUpdate',
  'rustChallengeII6ObjectOrDefault',
  'rustChallengeII6SliceLength',
  'rustChallengeII6LendThenGive',
  'rustChallengeII6ReturnTuple',
  'rustChallengeII6DependentBorrows',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: '標準ライブラリと引数の渡し方',
  problems,
  main: [
    publishedRegular('rustUseMax'),
    publishedRegular('rustUseSwap'),
    publishedRegular('rustUseModule'),
    publishedRegular('rustOverload1'),
    publishedRegular('rustOptionDefault'),
    publishedRegular('rustOptionIfLet'),
    publishedRegular('rustOverload2'),
    publishedRegular('rustPassByCopy'),
    publishedRegular('rustPassSlice'),
    publishedRegular('rustPassMutVec'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
