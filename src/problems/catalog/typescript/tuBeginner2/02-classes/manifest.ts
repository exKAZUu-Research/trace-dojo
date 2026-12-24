// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeII2LimitedRetreat',
  'typescriptChallengeII2ReadyToGo',
  'typescriptChallengeII2SeparateCounts',
  'typescriptChallengeII2SizeAndThisSize',
  'typescriptChallengeII2BorrowedTurtle',
  'typescriptChallengeII2OneCallLate',
  'typescriptChallengeII2TurnSwitch',
  'typescriptChallengeII2CombinedAllowance',
  'typescriptChallengeII2HandOver',
  'typescriptChallengeII2MarkAndChoose',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: 'クラスとインスタンス',
  problems,
  main: [
    publishedRegular('typescriptMakeClass1'),
    publishedRegular('typescriptMakeClass2'),
    publishedRegular('typescriptMakeClass3'),
    publishedRegular('typescriptMakeClass4'),
    publishedRegular('typescriptMakeClass5'),
    publishedRegular('typescriptMakeClass6'),
    publishedRegular('typescriptConstructor1'),
    publishedRegular('typescriptConstructor2'),
    publishedRegular('typescriptConstructor3'),
    publishedRegular('typescriptConstructor4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
