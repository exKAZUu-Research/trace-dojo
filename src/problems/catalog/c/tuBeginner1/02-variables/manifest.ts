import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeI2SnapshotCoordinates',
  'cChallengeI2CoordinateExchange',
  'cChallengeI2OverwrittenCandidate',
  'cChallengeI2RemainderSplit',
  'cChallengeI2ConstructionSnapshot',
  'cChallengeI2DependencyDiamond',
  'cChallengeI2SequentialAssignment',
  'cChallengeI2DivisionTiming',
  'cChallengeI2CompoundDependency',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('cSquare1'),
    publishedRegular('cSquare3'),
    publishedRegular('cSquare4'),
    publishedRegular('cVariable'),
    publishedRegular('cVariable2'),
    publishedRegular('cVariable3'),
    publishedRegular('cVariable4'),
    publishedRegular('cVariable5'),
    publishedRegular('cVariable6'),
    publishedRegular('cVariable7'),
    publishedRegular('cVariable8'),
    publishedRegular('cVariable10'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
