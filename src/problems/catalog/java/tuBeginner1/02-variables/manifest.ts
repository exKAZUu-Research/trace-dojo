import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import * as selectors from '../../selectors';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeI2SnapshotCoordinates',
  'challengeI2CoordinateExchange',
  'challengeI2OverwrittenCandidate',
  'challengeI2RemainderSplit',
  'challengeI2ConstructionSnapshot',
  'challengeI2DependencyDiamond',
  'challengeI2SequentialAssignment',
  'challengeI2DivisionTiming',
  'challengeI2CompoundDependency',
  'challengeI2RetainedHistory',
] as const;

export const variables = defineLecture({
  problems,
  main: [
    publishedRegular('square1'),
    publishedRegular('square2'),
    publishedRegular('square3'),
    publishedRegular('square4'),
    publishedRegular('variable'),
    publishedRegular('variable2'),
    publishedRegular('variable3'),
    publishedRegular('variable4'),
    publishedRegular('variable5'),
    publishedRegular('variable6'),
    publishedRegular('variable7'),
    publishedRegular('variable8'),
    publishedRegular('variable9'),
    publishedRegular('variable10'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner1L2CoordinateReadV1',
      'practiceEasyV1Beginner1L2CoordinateReadV2',
      'practiceEasyV1Beginner1L2CoordinateReadV3',
      'practiceEasyV1Beginner1L2UpdateAfterCreationV1',
      'practiceEasyV1Beginner1L2UpdateAfterCreationV2',
      'practiceEasyV1Beginner1L2UpdateAfterCreationV3',
      'practiceEasyV1Beginner1L2ReadExpressionV1',
      'practiceEasyV1Beginner1L2ReadExpressionV2',
      'practiceEasyV1Beginner1L2ReadExpressionV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
  selectors: selectors.variables,
});
