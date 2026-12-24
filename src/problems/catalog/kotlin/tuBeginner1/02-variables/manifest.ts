import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeI2SnapshotCoordinates',
  'kotlinChallengeI2CoordinateExchange',
  'kotlinChallengeI2RemainderSplit',
  'kotlinChallengeI2DependencyDiamond',
  'kotlinChallengeI2DivisionTiming',
  'kotlinChallengeI2CompoundDependency',
  'kotlinChallengeI2RetainedHistory',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('kotlinSquare2'),
    publishedRegular('kotlinSquare3'),
    publishedRegular('kotlinSquare4'),
    publishedRegular('kotlinVariable'),
    publishedRegular('kotlinVariable2'),
    publishedRegular('kotlinVariable3'),
    publishedRegular('kotlinVariable4'),
    publishedRegular('kotlinVariable5'),
    publishedRegular('kotlinVariable6'),
    publishedRegular('kotlinVariable7'),
    publishedRegular('kotlinVariable8'),
    publishedRegular('kotlinVariable10'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
