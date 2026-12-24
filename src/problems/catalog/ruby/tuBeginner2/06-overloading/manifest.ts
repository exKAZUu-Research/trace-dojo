// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeII6StoredDefault',
  'rubyChallengeII6DependentDefault',
  'rubyChallengeII6ImplicitSuper',
  'rubyChallengeII6ArgumentCount',
  'rubyChallengeII6KeywordSuper',
  'rubyChallengeII6SplatArray',
  'rubyChallengeII6ModuleSuper',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: 'モジュールと引数の渡し方',
  problems,
  main: [
    publishedRegular('rubyModule1'),
    publishedRegular('rubyModule2'),
    publishedRegular('rubyDefaultArgument1'),
    publishedRegular('rubyDefaultArgument2'),
    publishedRegular('rubyKeywordArgument1'),
    publishedRegular('rubyKeywordArgument2'),
    publishedRegular('rubyVariableArguments1'),
    publishedRegular('rubyVariableArguments2'),
    publishedRegular('rubyOverrideArguments1'),
    publishedRegular('rubyOverrideArguments2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
