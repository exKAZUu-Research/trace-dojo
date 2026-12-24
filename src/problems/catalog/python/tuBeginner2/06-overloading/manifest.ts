// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeII6OmittedAmount',
  'pythonChallengeII6NamedSettings',
  'pythonChallengeII6SecondIsOptional',
  'pythonChallengeII6GivenOrSaved',
  'pythonChallengeII6CountAndTurn',
  'pythonChallengeII6ChildDefault',
  'pythonChallengeII6ParentCallsChild',
  'pythonChallengeII6SuperWithTwo',
  'pythonChallengeII6SumOfArguments',
  'pythonChallengeII6AnyOrder',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: 'モジュールと引数の渡し方',
  problems,
  main: [
    publishedRegular('pythonModule1'),
    publishedRegular('pythonModule2'),
    publishedRegular('pythonModule3'),
    publishedRegular('pythonDefaultArgument1'),
    publishedRegular('pythonVariableArguments1'),
    publishedRegular('pythonDefaultArgument2'),
    publishedRegular('pythonDefaultArgument3'),
    publishedRegular('pythonOverrideDefault1'),
    publishedRegular('pythonOverrideDefault2'),
    publishedRegular('pythonOverrideDefault3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
