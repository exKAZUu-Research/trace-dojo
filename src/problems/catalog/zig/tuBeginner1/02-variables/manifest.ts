// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI2SnapshotCoordinates',
  'zigChallengeI2CoordinateExchange',
  'zigChallengeI2RemainderSplit',
  'zigChallengeI2ConstructionSnapshot',
  'zigChallengeI2DependencyDiamond',
  'zigChallengeI2SequentialAssignment',
  'zigChallengeI2CompoundDependency',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('zigSquare1'),
    publishedRegular('zigSquare2'),
    publishedRegular('zigSquare3'),
    publishedRegular('zigVariable1'),
    publishedRegular('zigVariable2'),
    publishedRegular('zigVariable3'),
    publishedRegular('zigVariable4'),
    publishedRegular('zigVariable5'),
    publishedRegular('zigVariable6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
