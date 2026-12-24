// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeII7ValidateBeforeMove',
  'zigChallengeII7FuelEmpty',
  'zigChallengeII7SkippedSuffix',
  'zigChallengeII7IfErrorElse',
  'zigChallengeII7UndoMove',
  'zigChallengeII7SecondRequest',
  'zigChallengeII7LeaveWholeLoop',
  'zigChallengeII7Translated',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: 'エラー処理',
  problems,
  main: [
    publishedRegular('zigError1'),
    publishedRegular('zigError2'),
    publishedRegular('zigError3'),
    publishedRegular('zigError4'),
    publishedRegular('zigOwnError1'),
    publishedRegular('zigOwnError2'),
    publishedRegular('zigOwnError3'),
    publishedRegular('zigOwnError4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
