// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeI4RestartedCountdown',
  'pythonChallengeI4IdleFirstPass',
  'pythonChallengeI4OuterTotal',
  'pythonChallengeI4MiddleTurn',
  'pythonChallengeI4ShrinkingInner',
  'pythonChallengeI4DecreaseThenTest',
  'pythonChallengeI4TwoIfs',
  'pythonChallengeI4NestedIf',
  'pythonChallengeI4PlusMinus',
  'pythonChallengeI4RememberPrevious',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('pythonDoubleLoop1'),
    publishedRegular('pythonDoubleLoop2'),
    publishedRegular('pythonDoubleLoop3'),
    publishedRegular('pythonDoubleLoop4'),
    publishedRegular('pythonDoubleLoop5'),
    publishedRegular('pythonIf1'),
    publishedRegular('pythonIf2'),
    publishedRegular('pythonIf3'),
    publishedRegular('pythonIf4'),
    publishedRegular('pythonIf5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
