// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeII5ProtectedCounter',
  'cChallengeII5ReverseOrder',
  'cChallengeII5SuperSuffix',
  'cChallengeII5TemplateDispatch',
  'cChallengeII5ReboundBase',
  'cChallengeII5SwapFunctions',
  'cChallengeII5ArrayDispatch',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '構造体の入れ子と関数ポインタ',
  problems,
  main: [
    publishedRegular('cInheritance1'),
    publishedRegular('cInheritance3'),
    publishedRegular('cInheritance4'),
    publishedRegular('cOverride1'),
    publishedRegular('cOverride2'),
    publishedRegular('cOverride3'),
    publishedRegular('cPolymorphism1'),
    publishedRegular('cPolymorphism2'),
    publishedRegular('cPolymorphism3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
