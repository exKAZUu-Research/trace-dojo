import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeI2SnapshotCoordinates',
  'bashChallengeI2CoordinateExchange',
  'bashChallengeI2OverwrittenCandidate',
  'bashChallengeI2ConstructionSnapshot',
  'bashChallengeI2DependencyDiamond',
  'bashChallengeI2DivisionTiming',
  'bashChallengeI2CompoundDependency',
] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    publishedRegular('bashSquare'),
    publishedRegular('bashRectangle'),
    publishedRegular('bashBackwardSquare'),
    publishedRegular('bashVariable'),
    publishedRegular('bashReassignment'),
    publishedRegular('bashExpression'),
    publishedRegular('bashIncrement'),
    publishedRegular('bashCompoundAssignment'),
    publishedRegular('bashQuotientRemainder'),
    publishedRegular('bashParentheses'),
    publishedRegular('bashModuloChain'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
