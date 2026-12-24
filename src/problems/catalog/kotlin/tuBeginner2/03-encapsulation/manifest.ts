// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeII3RejectRequest',
  'kotlinChallengeII3SpendRequest',
  'kotlinChallengeII3ToggleMode',
  'kotlinChallengeII3ResetCounter',
  'kotlinChallengeII3SavedGetter',
  'kotlinChallengeII3TransferCredit',
  'kotlinChallengeII3PairedUpdate',
  'kotlinChallengeII3ThresholdPulse',
  'kotlinChallengeII3BoundedChanges',
  'kotlinChallengeII3ConsumeOldValue',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'プロパティとカプセル化',
  problems,
  main: [
    publishedRegular('kotlinEncapsulation'),
    publishedRegular('kotlinEncapsulationPrivateSet'),
    publishedRegular('kotlinWithoutEncapsulation'),
    publishedRegular('kotlinWithoutEncapsulation2'),
    publishedRegular('kotlinWithEncapsulation2'),
    publishedRegular('kotlinWithEncapsulation3'),
    publishedRegular('kotlinWithEncapsulation4'),
    publishedRegular('kotlinWithEncapsulation5'),
    publishedRegular('kotlinWithEncapsulation6'),
    publishedRegular('kotlinWithEncapsulation7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
