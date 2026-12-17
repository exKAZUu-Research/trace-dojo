import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeII2ConsumeMoves',
  'goChallengeII2OrientedStart',
  'goChallengeII2IndependentCounters',
  'goChallengeII2FieldParameter',
  'goChallengeII2StoredPartner',
  'goChallengeII2DelayedRequest',
  'goChallengeII2PairedFields',
  'goChallengeII2DerivedAllowance',
  'goChallengeII2ReplaceField',
  'goChallengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: '構造体とメソッド',
  problems,
  main: [
    publishedRegular('goMakeClass1'),
    publishedRegular('goMakeClass3'),
    publishedRegular('goMakeClass4'),
    publishedRegular('goMakeClass5'),
    publishedRegular('goMakeClass6'),
    publishedRegular('goConstructor1'),
    publishedRegular('goConstructor3'),
    publishedRegular('goConstructor4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
