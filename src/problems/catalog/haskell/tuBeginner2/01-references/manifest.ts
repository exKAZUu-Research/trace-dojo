// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeII1TwoNames',
  'haskellChallengeII1SwappedNames',
  'haskellChallengeII1ListAlias',
  'haskellChallengeII1VanishedBlocker',
  'haskellChallengeII1KeptReference',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '同じ亀を指す名前',
  problems,
  main: [
    publishedRegular('haskellMultiTurtle'),
    publishedRegular('haskellMultiTurtleLoop'),
    publishedRegular('haskellTurtleList'),
    publishedRegular('haskellGarbageCollection'),
    publishedRegular('haskellGarbageCollectionChain'),
    publishedRegular('haskellGarbageCollectionFunction'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
