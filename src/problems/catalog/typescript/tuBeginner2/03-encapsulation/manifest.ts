// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeII3OnlyOneToThree',
  'typescriptChallengeII3Wallet',
  'typescriptChallengeII3FlipDirection',
  'typescriptChallengeII3ResetOnlyCount',
  'typescriptChallengeII3OldReading',
  'typescriptChallengeII3TakeAndReturn',
  'typescriptChallengeII3NarrowOrWide',
  'typescriptChallengeII3EveryThird',
  'typescriptChallengeII3LowestLevel',
  'typescriptChallengeII3CountdownTicket',
] as const;

export const encapsulation = defineLecture({
  id: 'encapsulation',
  title: 'カプセル化',
  problems,
  main: [
    publishedRegular('typescriptEncapsulation'),
    publishedRegular('typescriptWithoutEncapsulation'),
    publishedRegular('typescriptWithEncapsulation'),
    publishedRegular('typescriptWithoutEncapsulation2'),
    publishedRegular('typescriptWithEncapsulation2'),
    publishedRegular('typescriptWithEncapsulation3'),
    publishedRegular('typescriptWithEncapsulation4'),
    publishedRegular('typescriptWithEncapsulation5'),
    publishedRegular('typescriptWithEncapsulation6'),
    publishedRegular('typescriptWithEncapsulation7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
