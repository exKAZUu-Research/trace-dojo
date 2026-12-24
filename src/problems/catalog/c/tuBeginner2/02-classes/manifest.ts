// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeII2ConsumeMoves',
  'cChallengeII2OrientedStart',
  'cChallengeII2IndependentCounters',
  'cChallengeII2FieldParameter',
  'cChallengeII2StoredPartner',
  'cChallengeII2DelayedRequest',
  'cChallengeII2PairedFields',
  'cChallengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: '構造体と関数',
  problems,
  main: [
    publishedRegular('cMakeClass1'),
    publishedRegular('cMakeClass3'),
    publishedRegular('cMakeClass4'),
    publishedRegular('cMakeClass5'),
    publishedRegular('cMakeClass6'),
    publishedRegular('cStructCopy'),
    publishedRegular('cConstructor1'),
    publishedRegular('cConstructor3'),
    publishedRegular('cConstructor4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
