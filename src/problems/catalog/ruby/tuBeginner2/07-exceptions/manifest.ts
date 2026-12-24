// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeII7CheckArgument',
  'rubyChallengeII7UpdatedStock',
  'rubyChallengeII7MethodRescue',
  'rubyChallengeII7EnsureOnReturn',
  'rubyChallengeII7GiveUpRetry',
  'rubyChallengeII7OutOfStock',
  'rubyChallengeII7TranslatedError',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: '例外',
  problems,
  main: [
    publishedRegular('rubyException1'),
    publishedRegular('rubyException2'),
    publishedRegular('rubyException3'),
    publishedRegular('rubyException4'),
    publishedRegular('rubyException5'),
    publishedRegular('rubyCustomException1'),
    publishedRegular('rubyCustomException2'),
    publishedRegular('rubyCustomException3'),
    publishedRegular('rubyCustomException4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
