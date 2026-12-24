// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeII5InheritedCount',
  'pythonChallengeII5SwappedOrder',
  'pythonChallengeII5StepBackAfter',
  'pythonChallengeII5DoubledMode',
  'pythonChallengeII5TwoUnits',
  'pythonChallengeII5SelectedChild',
  'pythonChallengeII5PickFromChoices',
  'pythonChallengeII5HalfOverridden',
  'pythonChallengeII5ThreeGenerations',
  'pythonChallengeII5EvenUsesParent',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '継承',
  problems,
  main: [
    publishedRegular('pythonInheritance1'),
    publishedRegular('pythonInheritance2'),
    publishedRegular('pythonInheritance3'),
    publishedRegular('pythonInheritance4'),
    publishedRegular('pythonOverride1'),
    publishedRegular('pythonOverride2'),
    publishedRegular('pythonOverride3'),
    publishedRegular('pythonPolymorphism1'),
    publishedRegular('pythonPolymorphism2'),
    publishedRegular('pythonPolymorphism3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
