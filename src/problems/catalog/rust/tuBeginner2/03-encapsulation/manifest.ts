// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeII3RejectRequest',
  'rustChallengeII3SpendRequest',
  'rustChallengeII3ToggleMode',
  'rustChallengeII3ResetCounter',
  'rustChallengeII3SavedGetter',
  'rustChallengeII3TransferCredit',
  'rustChallengeII3AcceptedOrNot',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'カプセル化',
  problems,
  main: [
    publishedRegular('rustEncapsulation'),
    publishedRegular('rustWithEncapsulation3'),
    publishedRegular('rustWithoutEncapsulation'),
    publishedRegular('rustWithoutEncapsulation2'),
    publishedRegular('rustWithEncapsulation'),
    publishedRegular('rustWithEncapsulation2'),
    publishedRegular('rustWithEncapsulation4'),
    publishedRegular('rustWithEncapsulation5'),
    publishedRegular('rustWithEncapsulation6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
