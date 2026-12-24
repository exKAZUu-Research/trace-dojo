// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeII3SpendRequest',
  'bashChallengeII3ToggleMode',
  'bashChallengeII3ResetCounter',
  'bashChallengeII3SavedGetter',
  'bashChallengeII3PairedUpdate',
  'bashChallengeII3ThresholdPulse',
  'bashChallengeII3BoundedChanges',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: '関数による状態の管理',
  problems,
  main: [
    publishedRegular('bashPassTurtle1'),
    publishedRegular('bashPassTurtle2'),
    publishedRegular('bashSetter1'),
    publishedRegular('bashSetter2'),
    publishedRegular('bashCheckedChange1'),
    publishedRegular('bashCheckedChange2'),
    publishedRegular('bashCheckedChange3'),
    publishedRegular('bashCheckedChange4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
