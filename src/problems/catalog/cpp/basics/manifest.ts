import { type CourseManifest, defineCourse } from '../../../courses/manifest';
import { movement } from './01-movement/manifest';

export const bindCppBasics = (): CourseManifest<'cppBasics'> =>
  defineCourse({
    id: 'cppBasics',
    title: 'C++ 基礎',
    language: 'cpp',
    problemIdPrefix: 'cppBasics-',
    mainDefaults: { title: 'original', seed: 'exerciseId' },
    linkAvailability: 'always',
    challengeAccess: 'currentList',
    regularChallengeResume: 'currentList',
    lectures: [movement],
  });
