// code-gauge-allow-file duplicateLines -- Each language's course binds the same Java lecture order, which the courses mirror by design.
import { type CourseManifest, defineCourse } from '../../../courses/manifest';
import { references } from './01-references/manifest';
import { classes } from './02-classes/manifest';
import { encapsulation } from './03-encapsulation/manifest';
import { staticMembers } from './04-static-members/manifest';
import { inheritance } from './05-inheritance/manifest';
import { overloading } from './06-overloading/manifest';
import { exceptions } from './07-exceptions/manifest';
import { multidimensionalArrays } from './08-multidimensional-arrays/manifest';

export const bindTypeScriptTuBeginner2 = (): CourseManifest<'typescriptTuBeginner2'> =>
  defineCourse({
    id: 'typescriptTuBeginner2',
    title: '初級プログラミングⅡ',
    language: 'typescript',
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
