// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeII5ReverseOrder',
  'bashChallengeII5SuperSuffix',
  'bashChallengeII5TemplateDispatch',
  'bashChallengeII5ArrayDispatch',
  'bashChallengeII5MixedHelpers',
  'bashChallengeII5SuperChain',
  'bashChallengeII5StateOverride',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '関数の組み合わせと種類分け',
  problems,
  main: [
    publishedRegular('bashCombine1'),
    publishedRegular('bashCombine2'),
    publishedRegular('bashCombine3'),
    publishedRegular('bashExtend1'),
    publishedRegular('bashExtend2'),
    publishedRegular('bashKind1'),
    publishedRegular('bashKind2'),
    publishedRegular('bashKind3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
