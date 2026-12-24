// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeII3RejectRequest',
  'cChallengeII3SpendRequest',
  'cChallengeII3ToggleMode',
  'cChallengeII3ResetCounter',
  'cChallengeII3SavedGetter',
  'cChallengeII3TransferCredit',
  'cChallengeII3PairedUpdate',
  'cChallengeII3ThresholdPulse',
  'cChallengeII3ConsumeOldValue',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'カプセル化',
  problems,
  main: [
    publishedRegular('cEncapsulation'),
    publishedRegular('cEncapsulation2'),
    publishedRegular('cWithoutEncapsulation'),
    publishedRegular('cWithoutEncapsulation2'),
    publishedRegular('cWithEncapsulation2'),
    publishedRegular('cWithEncapsulation4'),
    publishedRegular('cWithEncapsulation5'),
    publishedRegular('cWithEncapsulation6'),
    publishedRegular('cWithEncapsulation7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
