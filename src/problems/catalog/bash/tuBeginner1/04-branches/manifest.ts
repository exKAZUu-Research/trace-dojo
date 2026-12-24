// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeI4GridAccumulator',
  'bashChallengeI4InnerAlternation',
  'bashChallengeI4DependentStart',
  'bashChallengeI4UpdatedCondition',
  'bashChallengeI4IndependentConditions',
  'bashChallengeI4NestedConditions',
  'bashChallengeI4LaggedState',
] as const;

export const branches = defineLecture({
  id: 'branches',
  title: '二重ループと条件分岐',
  problems,
  main: [
    publishedRegular('bashDoubleLoop1'),
    publishedRegular('bashDoubleLoop2'),
    publishedRegular('bashDoubleLoop3'),
    publishedRegular('bashDoubleLoop4'),
    publishedRegular('bashIf1'),
    publishedRegular('bashIf2'),
    publishedRegular('bashIf3'),
    publishedRegular('bashIf4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
