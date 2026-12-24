// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeII3RejectOutOfRange',
  'haskellChallengeII3BoundedSteps',
  'haskellChallengeII3OldValueFirst',
  'haskellChallengeII3EverySecondRequest',
  'haskellChallengeII3ToggleMode',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: '値を確かめて作る関数',
  problems,
  main: [
    publishedRegular('haskellBundledFunctions'),
    publishedRegular('haskellBundledFunctionsRead'),
    publishedRegular('haskellPassTurtle'),
    publishedRegular('haskellPassTurtleNested'),
    publishedRegular('haskellCheckedSpeed'),
    publishedRegular('haskellCheckedDirection'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
