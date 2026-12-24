import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeII4ConstructionTotal',
  'goChallengeII4CommonBudget',
  'goChallengeII4DefaultSnapshot',
  'goChallengeII4ResetShared',
  'goChallengeII4PairUtility',
  'goChallengeII4SharedMode',
  'goChallengeII4LocalAndGlobal',
  'goChallengeII4OffsetReturn',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'パッケージレベルの変数と関数',
  problems,
  main: [
    publishedRegular('goStaticMethod2'),
    publishedRegular('goStaticMethod4'),
    publishedRegular('goStaticField1'),
    publishedRegular('goStaticField2'),
    publishedRegular('goStaticField4'),
    publishedRegular('goStaticField6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
