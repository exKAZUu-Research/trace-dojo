// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeII1SwapHandles',
  'bashChallengeII1ReplaceSlot',
  'bashChallengeII1DetachAlias',
  'bashChallengeII1BlockedLane',
  'bashChallengeII1RepeatedEntry',
  'bashChallengeII1KeepOriginal',
  'bashChallengeII1ParameterRebind',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '亀の参照と片付け',
  problems,
  main: [
    publishedRegular('bashMultiTurtle1'),
    publishedRegular('bashMultiTurtle2'),
    publishedRegular('bashMultiTurtle3'),
    publishedRegular('bashMultiTurtle4'),
    publishedRegular('bashMultiTurtle5'),
    publishedRegular('bashRemoveTurtle1'),
    publishedRegular('bashRemoveTurtle2'),
    publishedRegular('bashRemoveTurtle3'),
    publishedRegular('bashRemoveTurtle4'),
    publishedRegular('bashRemoveTurtle5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
