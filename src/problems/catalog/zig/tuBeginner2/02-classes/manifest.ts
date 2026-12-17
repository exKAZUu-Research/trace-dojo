// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeII2ConsumeMoves',
  'zigChallengeII2OrientedStart',
  'zigChallengeII2IndependentCounters',
  'zigChallengeII2StoredPartner',
  'zigChallengeII2DelayedRequest',
  'zigChallengeII2PairedFields',
  'zigChallengeII2ReplaceField',
  'zigChallengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: '構造体とメソッド',
  problems,
  main: [
    publishedRegular('zigStruct1'),
    publishedRegular('zigStruct2'),
    publishedRegular('zigStruct3'),
    publishedRegular('zigStruct4'),
    publishedRegular('zigStruct5'),
    publishedRegular('zigInit1'),
    publishedRegular('zigInit2'),
    publishedRegular('zigInit3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
