// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeI4OuterTotal',
  'rubyChallengeI4MiddleTurn',
  'rubyChallengeI4DecreaseThenTest',
  'rubyChallengeI4TwoIfs',
  'rubyChallengeI4NestedIf',
  'rubyChallengeI4PlusMinus',
  'rubyChallengeI4RememberPrevious',
  'rubyChallengeI4SkippedCount',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('rubyDoubleLoop1'),
    publishedRegular('rubyDoubleLoop2'),
    publishedRegular('rubyDoubleLoop3'),
    publishedRegular('rubyIf1'),
    publishedRegular('rubyIf2'),
    publishedRegular('rubyIf3'),
    publishedRegular('rubyUnless1'),
    publishedRegular('rubyUnless2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
