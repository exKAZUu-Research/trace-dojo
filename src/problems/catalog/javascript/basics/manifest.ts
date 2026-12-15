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
import { higherOrderFunctions } from './10-higher-order-functions/manifest';
import { closures } from './11-closures/manifest';
import { classes } from './12-classes/manifest';
import { inheritance } from './13-inheritance/manifest';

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
      higherOrderFunctions,
      closures,
      classes,
      inheritance,
    ],
  });
