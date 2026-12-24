import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeI2SnapshotCoordinates',
  'dartChallengeI2CoordinateExchange',
  'dartChallengeI2OverwrittenCandidate',
  'dartChallengeI2RemainderSplit',
  'dartChallengeI2ConstructionSnapshot',
  'dartChallengeI2DependencyDiamond',
  'dartChallengeI2DivisionTiming',
  'dartChallengeI2CompoundDependency',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('dartSquare1'),
    publishedRegular('dartSquare4'),
    publishedRegular('dartBackwardSide'),
    publishedRegular('dartVariable'),
    publishedRegular('dartVariable2'),
    publishedRegular('dartVariable3'),
    publishedRegular('dartVariable4'),
    publishedRegular('dartVariable5'),
    publishedRegular('dartVariable6'),
    publishedRegular('dartVariable7'),
    publishedRegular('dartVariable8'),
    publishedRegular('dartVariable10'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
