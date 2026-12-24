// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeII6StoredDefault',
  'kotlinChallengeII6BooleanAndNumber',
  'kotlinChallengeII6OneAndTwoFields',
  'kotlinChallengeII6ObjectOrDefault',
  'kotlinChallengeII6TextAndCount',
  'kotlinChallengeII6InheritedSignature',
  'kotlinChallengeII6DelegatedOverride',
  'kotlinChallengeII6ChosenSuperSignature',
  'kotlinChallengeII6ArrayOrScalar',
  'kotlinChallengeII6ArgumentOrder',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: 'パッケージとオーバーロード',
  problems,
  main: [
    publishedRegular('kotlinPackage1'),
    publishedRegular('kotlinPackage2'),
    publishedRegular('kotlinPackage3'),
    publishedRegular('kotlinOverload1'),
    publishedRegular('kotlinOverload2'),
    publishedRegular('kotlinOverload3'),
    publishedRegular('kotlinOverload4'),
    publishedRegular('kotlinOverloadAndOverride1'),
    publishedRegular('kotlinOverloadAndOverride2'),
    publishedRegular('kotlinOverloadAndOverride3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
