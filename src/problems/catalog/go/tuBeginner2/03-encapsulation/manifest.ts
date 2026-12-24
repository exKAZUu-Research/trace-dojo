import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeII3RejectRequest',
  'goChallengeII3SpendRequest',
  'goChallengeII3ToggleMode',
  'goChallengeII3ResetCounter',
  'goChallengeII3SavedGetter',
  'goChallengeII3TransferCredit',
  'goChallengeII3PairedUpdate',
  'goChallengeII3ThresholdPulse',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'ゲッターとセッター',
  problems,
  main: [
    publishedRegular('goEncapsulation'),
    publishedRegular('goWithoutEncapsulation'),
    publishedRegular('goWithEncapsulation'),
    publishedRegular('goWithoutEncapsulation2'),
    publishedRegular('goWithEncapsulation3'),
    publishedRegular('goWithEncapsulation4'),
    publishedRegular('goWithEncapsulation5'),
    publishedRegular('goWithEncapsulation6'),
    publishedRegular('goWithEncapsulation7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
