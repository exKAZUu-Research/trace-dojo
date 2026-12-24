// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeI2SnapshotCoordinates',
  'rustChallengeI2CoordinateExchange',
  'rustChallengeI2RemainderSplit',
  'rustChallengeI2DependencyDiamond',
  'rustChallengeI2DivisionTiming',
  'rustChallengeI2CompoundDependency',
  'rustChallengeI2BlockShadow',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('rustSquare2'),
    publishedRegular('rustSquare3'),
    publishedRegular('rustVariable'),
    publishedRegular('rustVariable2'),
    publishedRegular('rustVariable3'),
    publishedRegular('rustVariable5'),
    publishedRegular('rustVariable7'),
    publishedRegular('rustVariable9'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
