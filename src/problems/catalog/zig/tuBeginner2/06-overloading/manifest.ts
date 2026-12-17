// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeII6StoredDefault',
  'zigChallengeII6PartialUpdate',
  'zigChallengeII6ObjectOrDefault',
  'zigChallengeII6EmbeddedHelper',
  'zigChallengeII6NamedOrder',
  'zigChallengeII6ClampedRequest',
  'zigChallengeII6OptionalTotal',
] as const;

export const overloading = defineLecture({
  id: 'overloading',
  title: '標準ライブラリと引数の渡し方',
  problems,
  main: [
    publishedRegular('zigStd1'),
    publishedRegular('zigStd2'),
    publishedRegular('zigStd3'),
    publishedRegular('zigOptional1'),
    publishedRegular('zigOptional2'),
    publishedRegular('zigOptional3'),
    publishedRegular('zigStructArgument1'),
    publishedRegular('zigStructArgument2'),
    publishedRegular('zigStructArgument3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
