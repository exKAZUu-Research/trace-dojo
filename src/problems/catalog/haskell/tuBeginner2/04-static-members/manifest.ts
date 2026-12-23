// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeII4CountAfterCreation',
  'haskellChallengeII4ResetCounter',
  'haskellChallengeII4CreationNumber',
  'haskellChallengeII4SavedThenUpdated',
  'haskellChallengeII4SharedMode',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'トップレベルの定数とIORef',
  problems,
  main: [
    publishedRegular('haskellTopLevelConstant'),
    publishedRegular('haskellTopLevelChooser'),
    publishedRegular('haskellTopLevelBoth'),
    publishedRegular('haskellIORefCounter'),
    publishedRegular('haskellIORefSetting'),
    publishedRegular('haskellIORefTotal'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
