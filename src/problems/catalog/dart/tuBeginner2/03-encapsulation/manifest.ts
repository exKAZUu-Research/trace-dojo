// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeII3RejectRequest',
  'dartChallengeII3ToggleMode',
  'dartChallengeII3SavedGetter',
  'dartChallengeII3TransferCredit',
  'dartChallengeII3ThresholdPulse',
  'dartChallengeII3BoundedChanges',
  'dartChallengeII3ConsumeOldValue',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'カプセル化',
  problems,
  main: [
    publishedRegular('dartEncapsulation'),
    publishedRegular('dartEncapsulationMethod'),
    publishedRegular('dartWithoutEncapsulation'),
    publishedRegular('dartWithoutEncapsulation2'),
    publishedRegular('dartWithEncapsulation'),
    publishedRegular('dartWithEncapsulation3'),
    publishedRegular('dartWithEncapsulation4'),
    publishedRegular('dartWithEncapsulation5'),
    publishedRegular('dartWithEncapsulation6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
