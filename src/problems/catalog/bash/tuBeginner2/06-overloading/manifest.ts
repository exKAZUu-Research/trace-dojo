import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeII6StoredDefault',
  'bashChallengeII6OneAndTwoFields',
  'bashChallengeII6ObjectOrDefault',
  'bashChallengeII6TextAndCount',
  'bashChallengeII6ArrayOrScalar',
  'bashChallengeII6DelegatedOverride',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: '関数の名前と引数の渡し方',
  problems,
  main: [
    publishedRegular('bashFunctionName1'),
    publishedRegular('bashFunctionName2'),
    publishedRegular('bashArgumentCount1'),
    publishedRegular('bashArgumentCount2'),
    publishedRegular('bashArgumentCount3'),
    publishedRegular('bashPassArguments1'),
    publishedRegular('bashPassArguments2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
