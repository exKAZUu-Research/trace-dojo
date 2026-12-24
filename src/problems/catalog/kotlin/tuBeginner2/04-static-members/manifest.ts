// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeII4ConstructionTotal',
  'kotlinChallengeII4CommonBudget',
  'kotlinChallengeII4DefaultSnapshot',
  'kotlinChallengeII4ResetShared',
  'kotlinChallengeII4PairUtility',
  'kotlinChallengeII4SharedMode',
  'kotlinChallengeII4LocalAndGlobal',
  'kotlinChallengeII4OffsetReturn',
  'kotlinChallengeII4IssuedNumber',
  'kotlinChallengeII4ReadTiming',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'companion object',
  problems,
  main: [
    publishedRegular('kotlinStaticMethod1'),
    publishedRegular('kotlinStaticMethod2'),
    publishedRegular('kotlinStaticMethod4'),
    publishedRegular('kotlinStaticField1'),
    publishedRegular('kotlinStaticField2'),
    publishedRegular('kotlinStaticField3'),
    publishedRegular('kotlinStaticField4'),
    publishedRegular('kotlinStaticField5'),
    publishedRegular('kotlinStaticField6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
