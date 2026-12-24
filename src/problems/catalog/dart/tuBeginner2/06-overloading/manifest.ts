// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeII6StoredDefault',
  'dartChallengeII6OneAndTwoFields',
  'dartChallengeII6BooleanAndNumber',
  'dartChallengeII6DelegatedOverride',
  'dartChallengeII6ChosenSuperSignature',
  'dartChallengeII6LibraryLimit',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: 'ライブラリと引数の渡し方',
  problems,
  main: [
    publishedRegular('dartLibrary1'),
    publishedRegular('dartLibrary2'),
    publishedRegular('dartLibrary3'),
    publishedRegular('dartOverload1'),
    publishedRegular('dartOverload3'),
    publishedRegular('dartOverload4'),
    publishedRegular('dartRequiredArguments'),
    publishedRegular('dartOverloadAndOverride1'),
    publishedRegular('dartOverloadAndOverride3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
