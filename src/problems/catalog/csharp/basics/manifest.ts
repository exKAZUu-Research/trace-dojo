import { type CourseManifest, defineCourse } from '../../../courses/manifest';
import { movement } from './01-movement/manifest';

export const bindCsharpBasics = (): CourseManifest<'csharpBasics'> =>
  defineCourse({
    id: 'csharpBasics',
    title: 'C# 基礎',
    language: 'csharp',
    problemIdPrefix: 'csharpBasics-',
    mainDefaults: { title: 'original', seed: 'exerciseId' },
    linkAvailability: 'always',
    challengeAccess: 'currentList',
    regularChallengeResume: 'currentList',
    lectures: [movement],
  });
