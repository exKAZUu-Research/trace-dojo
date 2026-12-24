// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeII8RowSum',
  'rubyChallengeII8ColumnSum',
  'rubyChallengeII8DiagonalCompare',
  'rubyChallengeII8RowNumbers',
  'rubyChallengeII8AliasedRow',
  'rubyChallengeII8CrossLayerSum',
  'rubyChallengeII8SwapRows',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元配列',
  problems,
  main: [
    publishedRegular('rubyNestedArray1'),
    publishedRegular('rubyNestedArray2'),
    publishedRegular('rubyNestedArray3'),
    publishedRegular('rubyNestedArray4'),
    publishedRegular('rubyTripleNestedArray1'),
    publishedRegular('rubyTripleNestedArray2'),
    publishedRegular('rubyTripleNestedArray3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
