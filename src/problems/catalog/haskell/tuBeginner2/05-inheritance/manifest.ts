// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeII5OverriddenOrder',
  'haskellChallengeII5AfterDefault',
  'haskellChallengeII5SameFunctionTwoTypes',
  'haskellChallengeII5PickedConstructor',
  'haskellChallengeII5ModeChoice',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '型クラス',
  problems,
  main: [
    publishedRegular('haskellTypeClass'),
    publishedRegular('haskellTypeClassGeneric'),
    publishedRegular('haskellDefaultMethod'),
    publishedRegular('haskellDefaultCallsMethod'),
    publishedRegular('haskellConstructorCase'),
    publishedRegular('haskellConstructorEquations'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
