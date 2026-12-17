import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeII5ProtectedCounter',
  'goChallengeII5ReverseOrder',
  'goChallengeII5SuperSuffix',
  'goChallengeII5ConstructorTransform',
  'goChallengeII5ReboundBase',
  'goChallengeII5SuperChain',
  'goChallengeII5StateOverride',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '埋め込みとインタフェース',
  problems,
  main: [
    publishedRegular('goInheritance1'),
    publishedRegular('goInheritance3'),
    publishedRegular('goInheritance4'),
    publishedRegular('goOverride1'),
    publishedRegular('goOverride2'),
    publishedRegular('goOverride3'),
    publishedRegular('goPolymorphism1'),
    publishedRegular('goPolymorphism2'),
    publishedRegular('goPolymorphism3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
