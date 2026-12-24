// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeI8ReverseRead',
  'haskellChallengeI8NeighborCompare',
  'haskellChallengeI8FirstMatch',
  'haskellChallengeI8CountChars',
  'haskellChallengeI8StopAtSeparator',
  'haskellChallengeI8ReplacedElement',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: 'リストと文字列',
  problems,
  main: [
    publishedRegular('haskellList'),
    publishedRegular('haskellListIndex'),
    publishedRegular('haskellListZip'),
    publishedRegular('haskellString'),
    publishedRegular('haskellStringCommands'),
    publishedRegular('haskellStringWords'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
