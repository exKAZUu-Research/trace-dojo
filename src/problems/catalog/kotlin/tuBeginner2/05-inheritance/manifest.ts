// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeII5ProtectedCounter',
  'kotlinChallengeII5ReverseOrder',
  'kotlinChallengeII5SuperSuffix',
  'kotlinChallengeII5ConstructorTransform',
  'kotlinChallengeII5TemplateDispatch',
  'kotlinChallengeII5ReboundBase',
  'kotlinChallengeII5ArrayDispatch',
  'kotlinChallengeII5MixedHelpers',
  'kotlinChallengeII5SuperChain',
  'kotlinChallengeII5StateOverride',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '継承',
  problems,
  main: [
    publishedRegular('kotlinInheritance1'),
    publishedRegular('kotlinInheritance2'),
    publishedRegular('kotlinInheritance3'),
    publishedRegular('kotlinInheritance4'),
    publishedRegular('kotlinOverride1'),
    publishedRegular('kotlinOverride2'),
    publishedRegular('kotlinOverride3'),
    publishedRegular('kotlinPolymorphism1'),
    publishedRegular('kotlinPolymorphism2'),
    publishedRegular('kotlinPolymorphism3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
