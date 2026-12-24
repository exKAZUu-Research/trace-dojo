// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeI2ShadowedCopy',
  'haskellChallengeI2Swap',
  'haskellChallengeI2QuotientRemainder',
  'haskellChallengeI2LateShadow',
  'haskellChallengeI2Diamond',
  'haskellChallengeI2DivisionOrder',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '束縛と演算',
  problems,
  main: [
    publishedRegular('haskellSquare'),
    publishedRegular('haskellSquareLeft'),
    publishedRegular('haskellLet'),
    publishedRegular('haskellLetChain'),
    publishedRegular('haskellLetDiv'),
    publishedRegular('haskellLetMod'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
