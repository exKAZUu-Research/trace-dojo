// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeII6StoredDefault',
  'haskellChallengeII6BoolAndInt',
  'haskellChallengeII6OptionalTurtle',
  'haskellChallengeII6ImportedMaximum',
  'haskellChallengeII6CaseOnMaybe',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: 'モジュールとMaybeの引数',
  problems,
  main: [
    publishedRegular('haskellImportSort'),
    publishedRegular('haskellImportChar'),
    publishedRegular('haskellOptionalArgument'),
    publishedRegular('haskellOptionalMaybe'),
    publishedRegular('haskellOverloadByType'),
    publishedRegular('haskellOverloadAndOverride'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
