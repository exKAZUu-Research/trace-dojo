// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeI8ReverseRead',
  'rubyChallengeI8NeighborCompare',
  'rubyChallengeI8FindPosition',
  'rubyChallengeI8CopyValue',
  'rubyChallengeI8CountChar',
  'rubyChallengeI8ReversedString',
  'rubyChallengeI8TotalLength',
  'rubyChallengeI8StopAtComma',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列と文字列',
  problems,
  main: [
    publishedRegular('rubyArray1'),
    publishedRegular('rubyArray2'),
    publishedRegular('rubyArray3'),
    publishedRegular('rubyArray4'),
    publishedRegular('rubyArray5'),
    publishedRegular('rubyString1'),
    publishedRegular('rubyString2'),
    publishedRegular('rubyString3'),
    publishedRegular('rubyString4'),
    publishedRegular('rubyString5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
