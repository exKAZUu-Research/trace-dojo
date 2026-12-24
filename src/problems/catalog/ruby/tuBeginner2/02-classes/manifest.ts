// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeII2LimitedBudget',
  'rubyChallengeII2SameNameParam',
  'rubyChallengeII2SharedTurtle',
  'rubyChallengeII2DelayedRequest',
  'rubyChallengeII2TurnSwitch',
  'rubyChallengeII2DerivedAllowance',
  'rubyChallengeII2MethodCallsMethod',
] as const;

export const classes = defineLecture({
  id: 'classes',
  title: 'クラスとインスタンス',
  problems,
  main: [
    publishedRegular('rubyMakeClass1'),
    publishedRegular('rubyMakeClass2'),
    publishedRegular('rubyMakeClass3'),
    publishedRegular('rubyMakeClass4'),
    publishedRegular('rubyConstructor1'),
    publishedRegular('rubyConstructor2'),
    publishedRegular('rubyConstructor3'),
    publishedRegular('rubyConstructor4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
