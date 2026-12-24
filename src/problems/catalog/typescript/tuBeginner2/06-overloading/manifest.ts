import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeII6FieldAsDefault',
  'typescriptChallengeII6SkipWithUndefined',
  'typescriptChallengeII6SecondIsOptional',
  'typescriptChallengeII6GivenOrSaved',
  'typescriptChallengeII6CopiedNumber',
  'typescriptChallengeII6ChildDefault',
  'typescriptChallengeII6ParentCallsChild',
  'typescriptChallengeII6SuperWithTwo',
  'typescriptChallengeII6SumOfArguments',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: '組み込みオブジェクトと引数の渡し方',
  problems,
  main: [
    publishedRegular('typescriptBuiltIn1'),
    publishedRegular('typescriptBuiltIn2'),
    publishedRegular('typescriptBuiltIn3'),
    publishedRegular('typescriptArgument1'),
    publishedRegular('typescriptArgument2'),
    publishedRegular('typescriptArgument3'),
    publishedRegular('typescriptArgument4'),
    publishedRegular('typescriptDefaultAndOverride1'),
    publishedRegular('typescriptDefaultAndOverride2'),
    publishedRegular('typescriptDefaultAndOverride3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
