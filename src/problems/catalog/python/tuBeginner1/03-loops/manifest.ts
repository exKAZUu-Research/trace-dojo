// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeI3CountdownAdvance',
  'pythonChallengeI3OddCounter',
  'pythonChallengeI3SpendTwo',
  'pythonChallengeI3SubtractedOrigin',
  'pythonChallengeI3HalvingStop',
  'pythonChallengeI3UpAndDown',
  'pythonChallengeI3MeetingValues',
  'pythonChallengeI3DecreaseFirst',
  'pythonChallengeI3EvenTotal',
  'pythonChallengeI3EmptyRange',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('pythonWhile1'),
    publishedRegular('pythonWhile2'),
    publishedRegular('pythonWhile3'),
    publishedRegular('pythonWhile4'),
    publishedRegular('pythonWhile5'),
    publishedRegular('pythonFor1'),
    publishedRegular('pythonFor2'),
    publishedRegular('pythonFor3'),
    publishedRegular('pythonFor4'),
    publishedRegular('pythonFor5'),
    publishedRegular('pythonFor6'),
    publishedRegular('pythonFor7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
