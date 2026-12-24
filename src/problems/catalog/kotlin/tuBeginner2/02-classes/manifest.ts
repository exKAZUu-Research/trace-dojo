// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeII2ConsumeMoves',
  'kotlinChallengeII2OrientedStart',
  'kotlinChallengeII2IndependentCounters',
  'kotlinChallengeII2FieldParameter',
  'kotlinChallengeII2StoredPartner',
  'kotlinChallengeII2DelayedRequest',
  'kotlinChallengeII2PairedFields',
  'kotlinChallengeII2DerivedAllowance',
  'kotlinChallengeII2ReplaceField',
  'kotlinChallengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: 'クラスとインスタンス',
  problems,
  main: [
    publishedRegular('kotlinMakeClass1'),
    publishedRegular('kotlinMakeClass2'),
    publishedRegular('kotlinMakeClass3'),
    publishedRegular('kotlinMakeClass4'),
    publishedRegular('kotlinMakeClass5'),
    publishedRegular('kotlinMakeClass6'),
    publishedRegular('kotlinConstructor1'),
    publishedRegular('kotlinConstructor2'),
    publishedRegular('kotlinConstructor3'),
    publishedRegular('kotlinConstructor4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
