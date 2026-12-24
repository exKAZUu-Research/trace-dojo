import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeII6StoredDefault',
  'goChallengeII6OneAndTwoFields',
  'goChallengeII6SeveralTurtles',
  'goChallengeII6TextAndCount',
  'goChallengeII6CountingClosure',
  'goChallengeII6MethodValue',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: 'パッケージと引数の渡し方',
  problems,
  main: [
    publishedRegular('goPackage1'),
    publishedRegular('goPackage2'),
    publishedRegular('goPackage3'),
    publishedRegular('goOverload1'),
    publishedRegular('goOverload2'),
    publishedRegular('goOverload3'),
    publishedRegular('goOverload4'),
    publishedRegular('goOverloadAndOverride1'),
    publishedRegular('goOverloadAndOverride2'),
    publishedRegular('goOverloadAndOverride3'),
  ],
  challenge: {
    regular: challenges,
    fillInBlank: challenges,
    bugFix: challenges,
  },
});
