import { type CourseManifest, defineCourse } from '../../../courses/manifest';
import { movement } from './01-movement/manifest';
import { variables } from './02-variables/manifest';
import { dataTypes } from './03-data-types/manifest';
import { branches } from './04-branches/manifest';
import { loops } from './05-loops/manifest';
import { functions } from './06-functions/manifest';
import { arrays } from './07-arrays/manifest';
import { collections } from './08-collections/manifest';
import { objects } from './09-objects/manifest';
import { pointers } from './10-pointers/manifest';
import { classes } from './11-classes/manifest';
import { inheritance } from './12-inheritance/manifest';
import { lifetimes } from './13-lifetimes/manifest';
import { templates } from './14-templates/manifest';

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
    lectures: [
      movement,
      variables,
      dataTypes,
      branches,
      loops,
      functions,
      arrays,
      collections,
      objects,
      pointers,
      classes,
      inheritance,
      lifetimes,
      templates,
    ],
  });
