// code-gauge-allow-file duplicateLines -- Each course explicitly binds its own lecture order to its configured handout slots.
import { type ConfiguredLectureIds, type CourseManifest, defineCourse } from '../../../courses/manifest';
import { movement } from './01-movement/manifest';
import { variables } from './02-variables/manifest';
import { loops } from './03-loops/manifest';
import { branches } from './04-branches/manifest';
import { selection } from './05-selection/manifest';
import { jumps } from './06-jumps/manifest';
import { methods } from './07-methods/manifest';
import { arrays } from './08-arrays/manifest';

export const bindTuBeginner1 = (configuredLectureIds: ConfiguredLectureIds): CourseManifest<'tuBeginner1'> => {
  const ids = configuredLectureIds.tuBeginner1;
  return defineCourse({
    id: 'tuBeginner1',
    title: '初級プログラミングⅠ',
    language: 'java',
    problemIdPrefix: '',
    mainDefaults: { title: 'original', seed: 'session' },
    linkAvailability: 'afterFirstVisit',
    regularChallengeResume: 'currentList',
    challengeAccess: 'savedProgramOrSnapshot',
    lectures: [
      { ...movement, id: ids?.[0] },
      { ...variables, id: ids?.[1] },
      { ...loops, id: ids?.[2] },
      { ...branches, id: ids?.[3] },
      { ...selection, id: ids?.[4] },
      { ...jumps, id: ids?.[5] },
      { ...methods, id: ids?.[6] },
      { ...arrays, id: ids?.[7] },
    ],
  });
};
