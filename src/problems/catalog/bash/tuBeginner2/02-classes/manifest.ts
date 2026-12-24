// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeII2ConsumeMoves',
  'bashChallengeII2OrientedStart',
  'bashChallengeII2IndependentCounters',
  'bashChallengeII2DelayedRequest',
  'bashChallengeII2PairedFields',
  'bashChallengeII2ReplaceField',
  'bashChallengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: '連想配列と関数',
  problems,
  main: [
    publishedRegular('bashRecord1'),
    publishedRegular('bashRecord2'),
    publishedRegular('bashRecord3'),
    publishedRegular('bashRecord4'),
    publishedRegular('bashRecord5'),
    publishedRegular('bashInit1'),
    publishedRegular('bashInit2'),
    publishedRegular('bashInit3'),
    publishedRegular('bashInit4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
