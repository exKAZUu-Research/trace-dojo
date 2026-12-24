// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeI7ValueSnapshot',
  'haskellChallengeI7TurtleArgument',
  'haskellChallengeI7EarlyGuard',
  'haskellChallengeI7ArgumentOrder',
  'haskellChallengeI7ChainedReturn',
  'haskellChallengeI7ReturnDoesNotStop',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数と戻り値',
  problems,
  main: [
    publishedRegular('haskellFunction'),
    publishedRegular('haskellFunctionArgument'),
    publishedRegular('haskellFunctionCallsFunction'),
    publishedRegular('haskellReturnValue'),
    publishedRegular('haskellReturnBool'),
    publishedRegular('haskellReturnFromIO'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
