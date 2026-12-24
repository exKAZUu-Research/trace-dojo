// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeII3RejectRequest',
  'zigChallengeII3SpendRequest',
  'zigChallengeII3ToggleMode',
  'zigChallengeII3ResetCounter',
  'zigChallengeII3SavedGetter',
  'zigChallengeII3TransferCredit',
  'zigChallengeII3ConsumeOldValue',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'メソッドによる状態の管理',
  problems,
  main: [
    publishedRegular('zigChangeSpeed'),
    publishedRegular('zigGetSpeed'),
    publishedRegular('zigDrawSquare'),
    publishedRegular('zigDrawCurve'),
    publishedRegular('zigSquareMethod'),
    publishedRegular('zigCurveMethod'),
    publishedRegular('zigClampSpeed'),
    publishedRegular('zigTeleport'),
    publishedRegular('zigOperation'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
