import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeI2CopiedHeight',
  'typescriptChallengeI2CoordinateExchange',
  'typescriptChallengeI2KeptValue',
  'typescriptChallengeI2QuotientRemainder',
  'typescriptChallengeI2LateChange',
  'typescriptChallengeI2TwoBranches',
  'typescriptChallengeI2HeightFirst',
  'typescriptChallengeI2MultiplyOrder',
  'typescriptChallengeI2ChainedUpdate',
  'typescriptChallengeI2SavedMiddle',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('typescriptSquare1'),
    publishedRegular('typescriptSquare2'),
    publishedRegular('typescriptSquare3'),
    publishedRegular('typescriptVariable1'),
    publishedRegular('typescriptVariable2'),
    publishedRegular('typescriptVariable3'),
    publishedRegular('typescriptVariable4'),
    publishedRegular('typescriptVariable5'),
    publishedRegular('typescriptVariable6'),
    publishedRegular('typescriptVariable7'),
    publishedRegular('typescriptVariable8'),
    publishedRegular('typescriptVariable9'),
    publishedRegular('typescriptVariable10'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
