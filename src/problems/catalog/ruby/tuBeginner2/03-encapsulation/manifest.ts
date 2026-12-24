// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeII3RejectRequest',
  'rubyChallengeII3SpendRequest',
  'rubyChallengeII3ToggleMode',
  'rubyChallengeII3ResetCounter',
  'rubyChallengeII3SavedReader',
  'rubyChallengeII3ThresholdPulse',
  'rubyChallengeII3ReturnOldValue',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'カプセル化',
  problems,
  main: [
    publishedRegular('rubyWithoutEncapsulation'),
    publishedRegular('rubyWithoutEncapsulation2'),
    publishedRegular('rubyWithEncapsulation'),
    publishedRegular('rubyWithEncapsulation2'),
    publishedRegular('rubyWithEncapsulation3'),
    publishedRegular('rubyWithEncapsulation4'),
    publishedRegular('rubyWithEncapsulation5'),
    publishedRegular('rubyPrivate1'),
    publishedRegular('rubyPrivate2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
