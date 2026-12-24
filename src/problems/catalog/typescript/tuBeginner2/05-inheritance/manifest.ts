// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeII5ProtectedCounter',
  'typescriptChallengeII5ReverseOrder',
  'typescriptChallengeII5SuperSuffix',
  'typescriptChallengeII5ConstructorTransform',
  'typescriptChallengeII5TemplateDispatch',
  'typescriptChallengeII5ReboundBase',
  'typescriptChallengeII5ArrayDispatch',
  'typescriptChallengeII5MixedHelpers',
  'typescriptChallengeII5SuperChain',
  'typescriptChallengeII5StateOverride',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '継承',
  problems,
  main: [
    publishedRegular('typescriptInheritance1'),
    publishedRegular('typescriptInheritance2'),
    publishedRegular('typescriptInheritance3'),
    publishedRegular('typescriptInheritance4'),
    publishedRegular('typescriptOverride1'),
    publishedRegular('typescriptOverride2'),
    publishedRegular('typescriptOverride3'),
    publishedRegular('typescriptPolymorphism1'),
    publishedRegular('typescriptPolymorphism2'),
    publishedRegular('typescriptPolymorphism3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
