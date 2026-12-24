import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeII7ThrowBeforeMove',
  'haskellChallengeII7ThrowPartway',
  'haskellChallengeII7RecoverInside',
  'haskellChallengeII7CatchEachTime',
  'haskellChallengeII7Rethrow',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: 'Maybe・Eitherと例外',
  problems,
  main: [
    publishedRegular('haskellMaybeResult'),
    publishedRegular('haskellEitherResult'),
    publishedRegular('haskellThrowCatch'),
    publishedRegular('haskellTryResult'),
    publishedRegular('haskellExceptionValue'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
