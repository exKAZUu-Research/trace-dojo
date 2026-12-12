import { type ConfiguredLectureIds, type CourseManifest, defineCourse } from '../../../courses/manifest';
import { review } from './01-review/manifest';

export const bindTest = (configuredLectureIds: ConfiguredLectureIds): CourseManifest<'test'> => {
  const ids = configuredLectureIds.test;
  return defineCourse({
    id: 'test',
    title: '動作確認用',
    language: 'java',
    problemIdPrefix: '',
    mainDefaults: { title: 'original', seed: 'session' },
    linkAvailability: 'afterFirstVisit',
    regularChallengeResume: 'availableProgram',
    challengeAccess: 'savedProgramOrSnapshot',
    lectures: [{ ...review, id: ids?.[0] }],
  });
};
