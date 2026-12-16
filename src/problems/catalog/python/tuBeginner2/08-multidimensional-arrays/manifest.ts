// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeII8FirstRowTotal',
  'pythonChallengeII8FirstOfEachRow',
  'pythonChallengeII8CornerCheck',
  'pythonChallengeII8UnevenRows',
  'pythonChallengeII8UpdatedCell',
  'pythonChallengeII8RowNickname',
  'pythonChallengeII8PreviousLayer',
  'pythonChallengeII8TwoLayers',
  'pythonChallengeII8SavedRow',
  'pythonChallengeII8EveryValue',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元リスト',
  problems,
  main: [
    publishedRegular('pythonNestedList1'),
    publishedRegular('pythonNestedList2'),
    publishedRegular('pythonNestedList3'),
    publishedRegular('pythonNestedList4'),
    publishedRegular('pythonNestedList5'),
    publishedRegular('pythonNestedList6'),
    publishedRegular('pythonTripleNestedList1'),
    publishedRegular('pythonTripleNestedList2'),
    publishedRegular('pythonTripleNestedList3'),
    publishedRegular('pythonTripleNestedList4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
