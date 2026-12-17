import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeI2SnapshotCoordinates',
  'goChallengeI2CoordinateExchange',
  'goChallengeI2OverwrittenCandidate',
  'goChallengeI2RemainderSplit',
  'goChallengeI2ConstructionSnapshot',
  'goChallengeI2DependencyDiamond',
  'goChallengeI2SequentialAssignment',
  'goChallengeI2DivisionTiming',
  'goChallengeI2CompoundDependency',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('goSquare1'),
    publishedRegular('goSquare3'),
    publishedRegular('goSquare4'),
    publishedRegular('goVariable'),
    publishedRegular('goVariable2'),
    publishedRegular('goVariable3'),
    publishedRegular('goVariable4'),
    publishedRegular('goVariable5'),
    publishedRegular('goVariable6'),
    publishedRegular('goVariable7'),
    publishedRegular('goVariable8'),
    publishedRegular('goVariable9'),
    publishedRegular('goVariable10'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
