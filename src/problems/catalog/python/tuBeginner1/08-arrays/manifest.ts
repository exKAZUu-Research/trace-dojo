// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeI8BackwardIndex',
  'pythonChallengeI8OverwriteElement',
  'pythonChallengeI8CompareNext',
  'pythonChallengeI8FindFirst',
  'pythonChallengeI8ElementCopy',
  'pythonChallengeI8CountLetters',
  'pythonChallengeI8ReversedText',
  'pythonChallengeI8DifferentLabel',
  'pythonChallengeI8TotalLength',
  'pythonChallengeI8UntilComma',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: 'リストと文字列',
  problems,
  main: [
    publishedRegular('pythonList1'),
    publishedRegular('pythonList2'),
    publishedRegular('pythonList3'),
    publishedRegular('pythonList4'),
    publishedRegular('pythonList5'),
    publishedRegular('pythonString1'),
    publishedRegular('pythonString2'),
    publishedRegular('pythonString3'),
    publishedRegular('pythonString4'),
    publishedRegular('pythonString5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
