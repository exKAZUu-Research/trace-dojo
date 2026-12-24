// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeII2ConsumeMoves',
  'rustChallengeII2OrientedStart',
  'rustChallengeII2IndependentCounters',
  'rustChallengeII2FieldParameter',
  'rustChallengeII2ConsumeSelf',
  'rustChallengeII2DelayedRequest',
  'rustChallengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: '構造体とメソッド',
  problems,
  main: [
    publishedRegular('rustMakeClass1'),
    publishedRegular('rustMakeClass4'),
    publishedRegular('rustMakeClass5'),
    publishedRegular('rustMakeClass6'),
    publishedRegular('rustSharedReceiver'),
    publishedRegular('rustConstructor1'),
    publishedRegular('rustNewDerived'),
    publishedRegular('rustConstructor4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
