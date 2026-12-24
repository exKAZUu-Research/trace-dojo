// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeII4ConstructionTotal',
  'rubyChallengeII4CommonBudget',
  'rubyChallengeII4DefaultSnapshot',
  'rubyChallengeII4ResetShared',
  'rubyChallengeII4PairUtility',
  'rubyChallengeII4SharedMode',
  'rubyChallengeII4LocalAndGlobal',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'クラス変数とクラスメソッド',
  problems,
  main: [
    publishedRegular('rubyClassMethod1'),
    publishedRegular('rubyClassMethod2'),
    publishedRegular('rubyClassMethod3'),
    publishedRegular('rubyClassVariable1'),
    publishedRegular('rubyClassVariable2'),
    publishedRegular('rubyClassVariable3'),
    publishedRegular('rubyClassVariable4'),
    publishedRegular('rubyClassInstanceVariable1'),
    publishedRegular('rubyClassInstanceVariable2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
