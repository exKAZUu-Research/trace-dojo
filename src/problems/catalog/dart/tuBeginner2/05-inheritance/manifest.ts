// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeII5ProtectedCounter',
  'dartChallengeII5SuperSuffix',
  'dartChallengeII5ConstructorTransform',
  'dartChallengeII5TemplateDispatch',
  'dartChallengeII5ReboundBase',
  'dartChallengeII5SuperChain',
  'dartChallengeII5StateOverride',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '継承',
  problems,
  main: [
    publishedRegular('dartInheritance1'),
    publishedRegular('dartInheritance3'),
    publishedRegular('dartInheritance4'),
    publishedRegular('dartOverride1'),
    publishedRegular('dartOverride2'),
    publishedRegular('dartOverride3'),
    publishedRegular('dartPolymorphism1'),
    publishedRegular('dartPolymorphism2'),
    publishedRegular('dartPolymorphism3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
