// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeII3RejectRequest',
  'phpChallengeII3SpendRequest',
  'phpChallengeII3ToggleMode',
  'phpChallengeII3ResetCounter',
  'phpChallengeII3SavedGetter',
  'phpChallengeII3ThresholdPulse',
  'phpChallengeII3ConsumeOldValue',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'カプセル化',
  problems,
  main: [
    publishedRegular('phpEncapsulation1'),
    publishedRegular('phpEncapsulation2'),
    publishedRegular('phpWithoutEncapsulation1'),
    publishedRegular('phpWithoutEncapsulation2'),
    publishedRegular('phpWithEncapsulation1'),
    publishedRegular('phpWithEncapsulation2'),
    publishedRegular('phpWithEncapsulation3'),
    publishedRegular('phpWithEncapsulation4'),
    publishedRegular('phpWithEncapsulation5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
