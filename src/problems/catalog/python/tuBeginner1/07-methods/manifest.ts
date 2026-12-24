// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeI7ArgumentCopy',
  'pythonChallengeI7CornerTwice',
  'pythonChallengeI7LeftOver',
  'pythonChallengeI7NothingHappens',
  'pythonChallengeI7DivideOrder',
  'pythonChallengeI7CallInCall',
  'pythonChallengeI7StopHalfway',
  'pythonChallengeI7SameName',
  'pythonChallengeI7FarEnough',
  'pythonChallengeI7DoubledAgain',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('pythonFunction1'),
    publishedRegular('pythonFunction2'),
    publishedRegular('pythonFunction3'),
    publishedRegular('pythonFunction4'),
    publishedRegular('pythonFunction5'),
    publishedRegular('pythonReturn1'),
    publishedRegular('pythonReturn2'),
    publishedRegular('pythonReturn3'),
    publishedRegular('pythonReturn4'),
    publishedRegular('pythonReturn5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
