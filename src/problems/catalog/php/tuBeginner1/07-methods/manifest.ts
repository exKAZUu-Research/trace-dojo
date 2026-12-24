// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeI7ValueSnapshot',
  'phpChallengeI7ReturnedBudget',
  'phpChallengeI7ReturnSkipsSuffix',
  'phpChallengeI7ArgumentOrder',
  'phpChallengeI7LocalShadow',
  'phpChallengeI7CarriedReturn',
  'phpChallengeI7NestedCalls',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('phpFunction1'),
    publishedRegular('phpFunction2'),
    publishedRegular('phpFunction3'),
    publishedRegular('phpFunction4'),
    publishedRegular('phpReturn1'),
    publishedRegular('phpReturn2'),
    publishedRegular('phpReturn3'),
    publishedRegular('phpReturn4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
