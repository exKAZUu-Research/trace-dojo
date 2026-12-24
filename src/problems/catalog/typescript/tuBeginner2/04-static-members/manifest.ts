// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeII4ConstructionTotal',
  'typescriptChallengeII4CommonBudget',
  'typescriptChallengeII4DefaultSnapshot',
  'typescriptChallengeII4ResetShared',
  'typescriptChallengeII4PairUtility',
  'typescriptChallengeII4SharedMode',
  'typescriptChallengeII4LocalAndGlobal',
  'typescriptChallengeII4OffsetReturn',
  'typescriptChallengeII4IssuedNumber',
  'typescriptChallengeII4ReadTiming',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: '静的プロパティと静的メソッド',
  problems,
  main: [
    publishedRegular('typescriptStaticMethod1'),
    publishedRegular('typescriptStaticMethod2'),
    publishedRegular('typescriptStaticMethod3'),
    publishedRegular('typescriptStaticProperty1'),
    publishedRegular('typescriptStaticProperty2'),
    publishedRegular('typescriptStaticProperty3'),
    publishedRegular('typescriptStaticProperty4'),
    publishedRegular('typescriptStaticProperty5'),
    publishedRegular('typescriptStaticProperty6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
