// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeII6ValueAndAddress',
  'cChallengeII6SwapByAddress',
  'cChallengeII6SortedPair',
  'cChallengeII6SwitchTarget',
  'cChallengeII6PartialCount',
  'cChallengeII6ArrayModified',
  'cChallengeII6CallbackOrder',
  'cChallengeII6ReturnedCopy',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: '標準ライブラリと引数の渡し方',
  problems,
  main: [
    publishedRegular('cPackage1'),
    publishedRegular('cPackage2'),
    publishedRegular('cPackage3'),
    publishedRegular('cPassByAddress'),
    publishedRegular('cPassTwoResults'),
    publishedRegular('cPassArray'),
    publishedRegular('cPassStruct'),
    publishedRegular('cPassFunction1'),
    publishedRegular('cPassFunction2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
