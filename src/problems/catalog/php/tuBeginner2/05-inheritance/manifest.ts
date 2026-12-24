// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeII5ProtectedCounter',
  'phpChallengeII5ConstructorTransform',
  'phpChallengeII5TemplateDispatch',
  'phpChallengeII5MixedHelpers',
  'phpChallengeII5StateOverride',
  'phpChallengeII5InstanceOf',
  'phpChallengeII5ParentTypedArgument',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '継承',
  problems,
  main: [
    publishedRegular('phpInheritance1'),
    publishedRegular('phpInheritance2'),
    publishedRegular('phpInheritance3'),
    publishedRegular('phpOverride1'),
    publishedRegular('phpOverride2'),
    publishedRegular('phpOverride3'),
    publishedRegular('phpPolymorphism1'),
    publishedRegular('phpPolymorphism2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
