// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeII4ConstructionTotal',
  'dartChallengeII4CommonBudget',
  'dartChallengeII4DefaultSnapshot',
  'dartChallengeII4SharedMode',
  'dartChallengeII4OffsetReturn',
  'dartChallengeII4IssuedNumber',
  'dartChallengeII4ReadTiming',
] as const;

export const staticMembers = defineLecture({
  id: 'static-members',
  title: '静的フィールドと静的メソッド',
  problems,
  main: [
    publishedRegular('dartStaticMethod2'),
    publishedRegular('dartStaticMethod4'),
    publishedRegular('dartStaticField1'),
    publishedRegular('dartStaticField2'),
    publishedRegular('dartStaticField4'),
    publishedRegular('dartStaticField6'),
    publishedRegular('dartStaticConst'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
