// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeI7ParameterCopy',
  'rubyChallengeI7ReturnedRest',
  'rubyChallengeI7ArgumentPosition',
  'rubyChallengeI7SeparateLocals',
  'rubyChallengeI7ReturnInLoop',
  'rubyChallengeI7RepeatedReturn',
  'rubyChallengeI7PredicateLoop',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: 'メソッド',
  problems,
  main: [
    publishedRegular('rubyMethod1'),
    publishedRegular('rubyMethod2'),
    publishedRegular('rubyMethod3'),
    publishedRegular('rubyMethod4'),
    publishedRegular('rubyMethod5'),
    publishedRegular('rubyReturn1'),
    publishedRegular('rubyReturn2'),
    publishedRegular('rubyReturn3'),
    publishedRegular('rubyReturn4'),
    publishedRegular('rubyReturn5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
