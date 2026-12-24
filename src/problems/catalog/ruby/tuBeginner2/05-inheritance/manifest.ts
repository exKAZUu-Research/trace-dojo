// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeII5SharedCounter',
  'rubyChallengeII5AdjustedStart',
  'rubyChallengeII5CountingUnit',
  'rubyChallengeII5Reassigned',
  'rubyChallengeII5SuperChain',
  'rubyChallengeII5ConditionalSuper',
  'rubyChallengeII5MixedHelpers',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '継承',
  problems,
  main: [
    publishedRegular('rubyInheritance1'),
    publishedRegular('rubyInheritance2'),
    publishedRegular('rubyInheritance3'),
    publishedRegular('rubyOverride1'),
    publishedRegular('rubyOverride2'),
    publishedRegular('rubyOverride3'),
    publishedRegular('rubyPolymorphism1'),
    publishedRegular('rubyPolymorphism2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
