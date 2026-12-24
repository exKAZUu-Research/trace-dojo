import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeII6StoredDefault',
  'phpChallengeII6NamedFields',
  'phpChallengeII6DelegatedOverride',
  'phpChallengeII6ReferenceCounter',
  'phpChallengeII6ReferenceSwap',
  'phpChallengeII6ArrayArgument',
  'phpChallengeII6ArgumentCount',
  'phpChallengeII6BuiltInFunctions',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: '名前空間と引数の渡し方',
  problems,
  main: [
    publishedRegular('phpNamespace1'),
    publishedRegular('phpNamespace2'),
    publishedRegular('phpDefaultArgument1'),
    publishedRegular('phpDefaultArgument2'),
    publishedRegular('phpVariableArguments1'),
    publishedRegular('phpVariableArguments2'),
    publishedRegular('phpReference1'),
    publishedRegular('phpReference2'),
    publishedRegular('phpOverrideArguments1'),
    publishedRegular('phpOverrideArguments2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
