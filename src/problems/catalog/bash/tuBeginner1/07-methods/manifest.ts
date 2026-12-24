import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeI7ValueSnapshot',
  'bashChallengeI7ArgumentOrder',
  'bashChallengeI7NestedComposition',
  'bashChallengeI7ReturnInLoop',
  'bashChallengeI7LocalShadow',
  'bashChallengeI7PredicateLoop',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('bashFunction1'),
    publishedRegular('bashFunction2'),
    publishedRegular('bashFunction3'),
    publishedRegular('bashFunction4'),
    publishedRegular('bashFunction5'),
    publishedRegular('bashValue1'),
    publishedRegular('bashValue2'),
    publishedRegular('bashValue3'),
    publishedRegular('bashValue4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
