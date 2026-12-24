// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeI2CopyThenChange',
  'rubyChallengeI2ParallelAssignment',
  'rubyChallengeI2ConstructionSnapshot',
  'rubyChallengeI2DivisionOrder',
  'rubyChallengeI2UpdatedValue',
  'rubyChallengeI2MergedCalculation',
  'rubyChallengeI2SavedBeforeOverwrite',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('rubySquare'),
    publishedRegular('rubyRectangle'),
    publishedRegular('rubyBackwardSquare'),
    publishedRegular('rubyVariable'),
    publishedRegular('rubyReassignment'),
    publishedRegular('rubyExpression'),
    publishedRegular('rubyQuotientRemainder'),
    publishedRegular('rubySwap'),
    publishedRegular('rubyCompoundAssignment'),
    publishedRegular('rubyModuloChain'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
