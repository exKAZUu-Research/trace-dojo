import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeII4ConstructionTotal',
  'phpChallengeII4CommonBudget',
  'phpChallengeII4DefaultSnapshot',
  'phpChallengeII4ResetShared',
  'phpChallengeII4SharedMode',
  'phpChallengeII4LocalAndGlobal',
  'phpChallengeII4StaticVariable',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: '静的プロパティと静的メソッド',
  problems,
  main: [
    publishedRegular('phpStaticMethod1'),
    publishedRegular('phpStaticMethod2'),
    publishedRegular('phpStaticMethod3'),
    publishedRegular('phpStaticProperty1'),
    publishedRegular('phpStaticProperty2'),
    publishedRegular('phpStaticProperty3'),
    publishedRegular('phpStaticProperty4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
