// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeII7RejectedRetreat',
  'pythonChallengeII7StoppedPartway',
  'pythonChallengeII7UnreachedLines',
  'pythonChallengeII7HandledInside',
  'pythonChallengeII7PassItOn',
  'pythonChallengeII7EmptyOrder',
  'pythonChallengeII7OutOfStock',
  'pythonChallengeII7TurnOnOdd',
  'pythonChallengeII7LeaveLoop',
  'pythonChallengeII7RenamedError',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: '例外',
  problems,
  main: [
    publishedRegular('pythonException1'),
    publishedRegular('pythonException2'),
    publishedRegular('pythonException3'),
    publishedRegular('pythonException4'),
    publishedRegular('pythonException5'),
    publishedRegular('pythonCustomException1'),
    publishedRegular('pythonCustomException2'),
    publishedRegular('pythonCustomException3'),
    publishedRegular('pythonCustomException4'),
    publishedRegular('pythonCustomException5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
