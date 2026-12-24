// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeI5FirstTrueWins',
  'pythonChallengeI5RisingCategories',
  'pythonChallengeI5TotalSelector',
  'pythonChallengeI5SharedCase',
  'pythonChallengeI5FallbackState',
  'pythonChallengeI5TwoActions',
  'pythonChallengeI5MatchThenIf',
  'pythonChallengeI5SkippedElif',
  'pythonChallengeI5IfInsideCase',
  'pythonChallengeI5StateLoop',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('pythonElif1'),
    publishedRegular('pythonElif2'),
    publishedRegular('pythonElif3'),
    publishedRegular('pythonElif4'),
    publishedRegular('pythonElif5'),
    publishedRegular('pythonMatch1'),
    publishedRegular('pythonMatch2'),
    publishedRegular('pythonMatch3'),
    publishedRegular('pythonMatch4'),
    publishedRegular('pythonMatch5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
