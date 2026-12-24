// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeI8BackwardIndex',
  'typescriptChallengeI8OverwriteElement',
  'typescriptChallengeI8CompareNext',
  'typescriptChallengeI8FindFirst',
  'typescriptChallengeI8ElementCopy',
  'typescriptChallengeI8CountLetters',
  'typescriptChallengeI8ReversedText',
  'typescriptChallengeI8DifferentLabel',
  'typescriptChallengeI8TotalLength',
  'typescriptChallengeI8UntilComma',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列と文字列',
  problems,
  main: [
    publishedRegular('typescriptArray1'),
    publishedRegular('typescriptArray2'),
    publishedRegular('typescriptArray3'),
    publishedRegular('typescriptArray4'),
    publishedRegular('typescriptString1'),
    publishedRegular('typescriptString2'),
    publishedRegular('typescriptString3'),
    publishedRegular('typescriptString4'),
    publishedRegular('typescriptString5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
