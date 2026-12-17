// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeII3OnlyOneToThree',
  'pythonChallengeII3Wallet',
  'pythonChallengeII3FlipDirection',
  'pythonChallengeII3ResetOnlyCount',
  'pythonChallengeII3OldReading',
  'pythonChallengeII3TakeAndReturn',
  'pythonChallengeII3NarrowOrWide',
  'pythonChallengeII3EveryThird',
  'pythonChallengeII3LowestLevel',
  'pythonChallengeII3CountdownTicket',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'カプセル化',
  problems,
  main: [
    publishedRegular('pythonEncapsulation'),
    publishedRegular('pythonWithoutEncapsulation'),
    publishedRegular('pythonWithEncapsulation'),
    publishedRegular('pythonWithoutEncapsulation2'),
    publishedRegular('pythonWithEncapsulation2'),
    publishedRegular('pythonWithEncapsulation3'),
    publishedRegular('pythonWithEncapsulation4'),
    publishedRegular('pythonWithEncapsulation5'),
    publishedRegular('pythonWithEncapsulation6'),
    publishedRegular('pythonWithEncapsulation7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
