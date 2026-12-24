// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeII5WrapDefault',
  'rustChallengeII5TemplateDispatch',
  'rustChallengeII5ReboundBase',
  'rustChallengeII5MixedHelpers',
  'rustChallengeII5TraitConst',
  'rustChallengeII5TwoTraits',
  'rustChallengeII5ReplacedBox',
] as const;

export const inheritance = defineLecture({
  id: 'inheritance',
  title: 'トレイト',
  problems,
  main: [
    publishedRegular('rustInheritance2'),
    publishedRegular('rustTraitTwoTypes'),
    publishedRegular('rustInheritance4'),
    publishedRegular('rustOverride1'),
    publishedRegular('rustOverrideField'),
    publishedRegular('rustPolymorphism1'),
    publishedRegular('rustDynArgument'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
