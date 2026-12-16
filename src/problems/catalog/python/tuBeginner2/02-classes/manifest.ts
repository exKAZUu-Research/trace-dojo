// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeII2LimitedRetreat',
  'pythonChallengeII2ReadyToGo',
  'pythonChallengeII2SeparateCounts',
  'pythonChallengeII2SizeAndSelfSize',
  'pythonChallengeII2BorrowedTurtle',
  'pythonChallengeII2OneCallLate',
  'pythonChallengeII2TurnSwitch',
  'pythonChallengeII2CombinedAllowance',
  'pythonChallengeII2HandOver',
  'pythonChallengeII2MarkAndChoose',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: 'クラスとインスタンス',
  problems,
  main: [
    publishedRegular('pythonMakeClass1'),
    publishedRegular('pythonMakeClass2'),
    publishedRegular('pythonMakeClass3'),
    publishedRegular('pythonMakeClass4'),
    publishedRegular('pythonMakeClass5'),
    publishedRegular('pythonMakeClass6'),
    publishedRegular('pythonInit1'),
    publishedRegular('pythonInit2'),
    publishedRegular('pythonInit3'),
    publishedRegular('pythonInit4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
