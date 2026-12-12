import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import * as selectors from '../../selectors';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const keys = ['test1', 'test2', 'test3', 'test4', 'test5', 'test9', 'oop1', 'oop2'] as const;

export const review = defineLecture({
  problems,
  main: keys.map(publishedRegular),
  practice: {
    regular: [
      'practiceEasyV1TestL1HeadingOnlyV1',
      'practiceEasyV1TestL1HeadingOnlyV2',
      'practiceEasyV1TestL1HeadingOnlyV3',
      'practiceEasyV1TestL1ScalarUpdateV1',
      'practiceEasyV1TestL1ScalarUpdateV2',
      'practiceEasyV1TestL1ScalarUpdateV3',
      'practiceEasyV1TestL1SingleAliasV1',
      'practiceEasyV1TestL1SingleAliasV2',
      'practiceEasyV1TestL1SingleAliasV3',
    ],
  },
  challenge: { regular: keys, fillInBlank: keys, bugFix: keys },
  selectors: selectors.exceptions,
});
