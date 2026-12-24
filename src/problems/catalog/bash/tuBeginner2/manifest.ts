// code-gauge-allow-file duplicateLines -- Each course lists its own lectures, which follow the same order in every language.
import { type CourseManifest, defineCourse } from '../../../courses/manifest';
import { references } from './01-references/manifest';
import { classes } from './02-classes/manifest';
import { encapsulation } from './03-encapsulation/manifest';
import { staticMembers } from './04-static-members/manifest';
import { inheritance } from './05-inheritance/manifest';
import { overloading } from './06-overloading/manifest';
import { exceptions } from './07-exceptions/manifest';
import { multidimensionalArrays } from './08-multidimensional-arrays/manifest';

export const bindBashTuBeginner2 = (): CourseManifest<'bashTuBeginner2'> =>
  defineCourse({
    id: 'bashTuBeginner2',
    title: '初級プログラミングⅡ',
    language: 'bash',
    problemIdPrefix: '',
    mainDefaults: { title: 'original', seed: 'session' },
    linkAvailability: 'always',
    challengeAccess: 'currentList',
    regularChallengeResume: 'currentList',
    lectures: [
      references,
      classes,
      encapsulation,
      staticMembers,
      inheritance,
      overloading,
      exceptions,
      multidimensionalArrays,
    ],
  });
