// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeII4ConstructionTotal',
  'cChallengeII4CommonBudget',
  'cChallengeII4DefaultSnapshot',
  'cChallengeII4ResetShared',
  'cChallengeII4SharedMode',
  'cChallengeII4LocalAndGlobal',
  'cChallengeII4OffsetReturn',
  'cChallengeII4IssuedNumber',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'グローバル変数と static 変数',
  problems,
  main: [
    publishedRegular('cStaticLocal1'),
    publishedRegular('cStaticLocal2'),
    publishedRegular('cStaticLocal3'),
    publishedRegular('cStaticLocal4'),
    publishedRegular('cStaticField1'),
    publishedRegular('cStaticField2'),
    publishedRegular('cStaticField4'),
    publishedRegular('cStaticField6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
