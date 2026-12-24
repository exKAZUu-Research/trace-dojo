// code-gauge-allow-file duplicateLines -- Each course lists its own lectures, whose IDs match the Java course's.
import { type CourseManifest, defineCourse } from '../../../courses/manifest';
import { references } from './01-references/manifest';
import { classes } from './02-classes/manifest';
import { encapsulation } from './03-encapsulation/manifest';
import { staticMembers } from './04-static-members/manifest';
import { inheritance } from './05-inheritance/manifest';
import { overloading } from './06-overloading/manifest';
import { exceptions } from './07-exceptions/manifest';
import { multidimensionalArrays } from './08-multidimensional-arrays/manifest';

export const bindCTuBeginner2 = (): CourseManifest<'cTuBeginner2'> =>
  defineCourse({
    id: 'cTuBeginner2',
    title: '初級プログラミングⅡ',
    language: 'c',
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
