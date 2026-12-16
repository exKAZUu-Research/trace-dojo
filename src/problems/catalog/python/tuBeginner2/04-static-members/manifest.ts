// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeII4CountOfCreated',
  'pythonChallengeII4CommonTickets',
  'pythonChallengeII4ModeAtCreation',
  'pythonChallengeII4ResetForAll',
  'pythonChallengeII4MeetAndPart',
  'pythonChallengeII4FlippedByOther',
  'pythonChallengeII4OwnAndTotal',
  'pythonChallengeII4ShiftedOrigin',
  'pythonChallengeII4SerialNumber',
  'pythonChallengeII4BeforeDecrement',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'クラス変数と静的メソッド',
  problems,
  main: [
    publishedRegular('pythonStaticMethod1'),
    publishedRegular('pythonStaticMethod2'),
    publishedRegular('pythonStaticMethod3'),
    publishedRegular('pythonStaticMethod4'),
    publishedRegular('pythonClassVariable1'),
    publishedRegular('pythonClassVariable2'),
    publishedRegular('pythonClassVariable3'),
    publishedRegular('pythonClassVariable4'),
    publishedRegular('pythonClassVariable5'),
    publishedRegular('pythonClassVariable6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
