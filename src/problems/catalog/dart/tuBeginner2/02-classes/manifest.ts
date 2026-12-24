// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeII2ConsumeMoves',
  'dartChallengeII2IndependentCounters',
  'dartChallengeII2FieldParameter',
  'dartChallengeII2StoredPartner',
  'dartChallengeII2DelayedRequest',
  'dartChallengeII2PairedFields',
  'dartChallengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: 'クラスとインスタンス',
  problems,
  main: [
    publishedRegular('dartMakeClass1'),
    publishedRegular('dartMakeClass3'),
    publishedRegular('dartMakeClass4'),
    publishedRegular('dartMakeClass5'),
    publishedRegular('dartMakeClass6'),
    publishedRegular('dartConstructor1'),
    publishedRegular('dartConstructor3'),
    publishedRegular('dartConstructor4'),
    publishedRegular('dartNamedConstructor'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
