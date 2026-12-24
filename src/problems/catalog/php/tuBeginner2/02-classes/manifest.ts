// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeII2ConsumeMoves',
  'phpChallengeII2OrientedStart',
  'phpChallengeII2FieldParameter',
  'phpChallengeII2StoredPartner',
  'phpChallengeII2DelayedRequest',
  'phpChallengeII2TurnSwitch',
  'phpChallengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: 'クラスとインスタンス',
  problems,
  main: [
    publishedRegular('phpMakeClass1'),
    publishedRegular('phpMakeClass2'),
    publishedRegular('phpMakeClass3'),
    publishedRegular('phpMakeClass4'),
    publishedRegular('phpConstructor1'),
    publishedRegular('phpConstructor2'),
    publishedRegular('phpConstructor3'),
    publishedRegular('phpConstructor4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
