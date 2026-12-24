// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeII5OuterCounter',
  'zigChallengeII5ReverseOrder',
  'zigChallengeII5AppendedBack',
  'zigChallengeII5ShiftedInit',
  'zigChallengeII5ReboundUnion',
  'zigChallengeII5ArrayDispatch',
  'zigChallengeII5ThreeLayers',
  'zigChallengeII5AlternateBase',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '構造体の組み合わせとタグ付き共用体',
  problems,
  main: [
    publishedRegular('zigEmbedLine'),
    publishedRegular('zigEmbedOutside'),
    publishedRegular('zigEmbedTwice'),
    publishedRegular('zigSameName'),
    publishedRegular('zigWrapLength'),
    publishedRegular('zigUnionDraw'),
    publishedRegular('zigUnionTurn'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
