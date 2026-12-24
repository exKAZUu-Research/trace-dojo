// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeI2SnapshotCoordinates',
  'phpChallengeI2CoordinateExchange',
  'phpChallengeI2OverwrittenCandidate',
  'phpChallengeI2ConstructionSnapshot',
  'phpChallengeI2DependencyDiamond',
  'phpChallengeI2DivisionTiming',
  'phpChallengeI2CompoundDependency',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('phpSquare1'),
    publishedRegular('phpSquare2'),
    publishedRegular('phpVariable1'),
    publishedRegular('phpVariable2'),
    publishedRegular('phpVariable3'),
    publishedRegular('phpVariable4'),
    publishedRegular('phpVariable5'),
    publishedRegular('phpVariable6'),
    publishedRegular('phpVariable7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
