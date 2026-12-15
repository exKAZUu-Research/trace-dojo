import { type CourseManifest, defineCourse } from '../../../courses/manifest';
import { movement } from './01-movement/manifest';
import { variables } from './02-variables/manifest';
import { branches } from './03-branches/manifest';
import { loops } from './04-loops/manifest';
import { functions } from './05-functions/manifest';
import { arrays } from './06-arrays/manifest';
import { collections } from './07-collections/manifest';
import { objects } from './08-objects/manifest';

export const bindJavascriptBasics = (): CourseManifest<'javascriptBasics'> =>
  defineCourse({
    id: 'javascriptBasics',
    title: 'JavaScript 基礎',
    language: 'javascript',
    problemIdPrefix: 'javascriptBasics-',
    mainDefaults: { title: 'original', seed: 'exerciseId' },
    linkAvailability: 'always',
    challengeAccess: 'currentList',
    regularChallengeResume: 'currentList',
    lectures: [movement, variables, branches, loops, functions, arrays, collections, objects],
  });
