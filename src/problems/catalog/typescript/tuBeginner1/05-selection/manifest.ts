// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeI5FirstTrueWins',
  'typescriptChallengeI5RisingCategories',
  'typescriptChallengeI5TotalSelector',
  'typescriptChallengeI5SharedCase',
  'typescriptChallengeI5FallbackState',
  'typescriptChallengeI5TwoActions',
  'typescriptChallengeI5SwitchThenIf',
  'typescriptChallengeI5SkippedElseIf',
  'typescriptChallengeI5IfInsideCase',
  'typescriptChallengeI5StateLoop',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('typescriptElseIf1'),
    publishedRegular('typescriptElseIf2'),
    publishedRegular('typescriptElseIf3'),
    publishedRegular('typescriptElseIf4'),
    publishedRegular('typescriptElseIf5'),
    publishedRegular('typescriptSwitch1'),
    publishedRegular('typescriptSwitch2'),
    publishedRegular('typescriptSwitch3'),
    publishedRegular('typescriptSwitch4'),
    publishedRegular('typescriptSwitch5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
