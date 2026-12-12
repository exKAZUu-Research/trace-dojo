// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import * as selectors from '../../selectors';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeII8SelectedRowSum',
  'challengeII8ColumnSum',
  'challengeII8DiagonalComparison',
  'challengeII8RaggedRows',
  'challengeII8MatrixDependency',
  'challengeII8AliasedRow',
  'challengeII8LayerSelection',
  'challengeII8CrossLayerSum',
  'challengeII8ReplaceNestedRow',
  'challengeII8RaggedVolume',
] as const;

export const multidimensionalArrays = defineLecture({
  problems,
  main: [
    publishedRegular('twoDimensionalArray1'),
    publishedRegular('twoDimensionalArray2'),
    publishedRegular('twoDimensionalArray3'),
    publishedRegular('twoDimensionalArray4'),
    publishedRegular('twoDimensionalArray5'),
    publishedRegular('twoDimensionalArray6'),
    publishedRegular('threeDimensionalArray1'),
    publishedRegular('threeDimensionalArray2'),
    publishedRegular('threeDimensionalArray3'),
    publishedRegular('threeDimensionalArray4'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner2L8CellReadV1',
      'practiceEasyV1Beginner2L8CellReadV2',
      'practiceEasyV1Beginner2L8CellReadV3',
      'practiceEasyV1Beginner2L8CellUpdateV1',
      'practiceEasyV1Beginner2L8CellUpdateV2',
      'practiceEasyV1Beginner2L8CellUpdateV3',
      'practiceEasyV1Beginner2L8LayerReadV1',
      'practiceEasyV1Beginner2L8LayerReadV2',
      'practiceEasyV1Beginner2L8LayerReadV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
  selectors: selectors.exceptions,
});
