import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeI2CopiedHeight',
  'pythonChallengeI2SwapAtOnce',
  'pythonChallengeI2KeptValue',
  'pythonChallengeI2QuotientRemainder',
  'pythonChallengeI2LateChange',
  'pythonChallengeI2TwoBranches',
  'pythonChallengeI2HeightFirst',
  'pythonChallengeI2MultiplyOrder',
  'pythonChallengeI2ChainedUpdate',
  'pythonChallengeI2SavedMiddle',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('pythonSquare1'),
    publishedRegular('pythonSquare2'),
    publishedRegular('pythonSquare3'),
    publishedRegular('pythonSquare4'),
    publishedRegular('pythonVariable'),
    publishedRegular('pythonVariable2'),
    publishedRegular('pythonVariable3'),
    publishedRegular('pythonVariable4'),
    publishedRegular('pythonVariable5'),
    publishedRegular('pythonVariable6'),
    publishedRegular('pythonVariable7'),
    publishedRegular('pythonVariable8'),
    publishedRegular('pythonVariable9'),
    publishedRegular('pythonVariable10'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
