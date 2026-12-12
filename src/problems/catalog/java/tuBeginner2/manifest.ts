// code-gauge-allow-file duplicateLines -- Each course explicitly binds its own lecture order to its configured handout slots.
import { type ConfiguredLectureIds, type CourseManifest, defineCourse } from '../../../courses/manifest';
import { references } from './01-references/manifest';
import { classes } from './02-classes/manifest';
import { encapsulation } from './03-encapsulation/manifest';
import { staticMembers } from './04-static-members/manifest';
import { inheritance } from './05-inheritance/manifest';
import { overloading } from './06-overloading/manifest';
import { exceptions } from './07-exceptions/manifest';
import { multidimensionalArrays } from './08-multidimensional-arrays/manifest';

export const bindTuBeginner2 = (configuredLectureIds: ConfiguredLectureIds): CourseManifest<'tuBeginner2'> => {
  const ids = configuredLectureIds.tuBeginner2;
  return defineCourse({
    id: 'tuBeginner2',
    title: '初級プログラミングⅡ',
    language: 'java',
    problemIdPrefix: '',
    mainDefaults: { title: 'original', seed: 'session' },
    linkAvailability: 'afterFirstVisit',
    regularChallengeResume: 'currentList',
    challengeAccess: 'savedProgramOrSnapshot',
    lectures: [
      { ...references, id: ids?.[0] },
      { ...classes, id: ids?.[1] },
      { ...encapsulation, id: ids?.[2] },
      { ...staticMembers, id: ids?.[3] },
      { ...inheritance, id: ids?.[4] },
      { ...overloading, id: ids?.[5] },
      { ...exceptions, id: ids?.[6] },
      { ...multidimensionalArrays, id: ids?.[7] },
    ],
  });
};
