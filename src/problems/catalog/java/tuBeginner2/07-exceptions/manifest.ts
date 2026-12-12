// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import * as selectors from '../../selectors';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeII7ValidateBeforeMove',
  'challengeII7PartialProgress',
  'challengeII7SkippedTrySuffix',
  'challengeII7LocalRecovery',
  'challengeII7RethrowHeading',
  'challengeII7SecondRequestRejected',
  'challengeII7BudgetException',
  'challengeII7CatchEachIteration',
  'challengeII7CatchWholeLoop',
  'challengeII7TranslatedException',
] as const;

export const exceptions = defineLecture({
  problems,
  main: [
    publishedRegular('exception1'),
    publishedRegular('exception2'),
    publishedRegular('exception3'),
    publishedRegular('exception4'),
    publishedRegular('exception5'),
    publishedRegular('originalException1'),
    publishedRegular('originalException2'),
    publishedRegular('originalException3'),
    publishedRegular('originalException4'),
    publishedRegular('originalException5'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner2L7TrySuccessV1',
      'practiceEasyV1Beginner2L7TrySuccessV2',
      'practiceEasyV1Beginner2L7TrySuccessV3',
      'practiceEasyV1Beginner2L7ExceptionSkipV1',
      'practiceEasyV1Beginner2L7ExceptionSkipV2',
      'practiceEasyV1Beginner2L7ExceptionSkipV3',
      'practiceEasyV1Beginner2L7CustomExceptionV1',
      'practiceEasyV1Beginner2L7CustomExceptionV2',
      'practiceEasyV1Beginner2L7CustomExceptionV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
  selectors: selectors.exceptions,
});
