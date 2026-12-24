import { type CourseManifest, defineCourse } from '../../../courses/manifest';
import { movement } from './01-movement/manifest';
import { variables } from './02-variables/manifest';
import { loops } from './03-loops/manifest';
import { branches } from './04-branches/manifest';
import { selection } from './05-selection/manifest';
import { jumps } from './06-jumps/manifest';
import { methods } from './07-methods/manifest';
import { arrays } from './08-arrays/manifest';

export const bindTypeScriptTuBeginner1 = (): CourseManifest<'typescriptTuBeginner1'> =>
  defineCourse({
    id: 'typescriptTuBeginner1',
    title: '初級プログラミングⅠ',
    language: 'typescript',
    problemIdPrefix: '',
    mainDefaults: { title: 'original', seed: 'session' },
    linkAvailability: 'always',
    challengeAccess: 'currentList',
    regularChallengeResume: 'currentList',
    lectures: [movement, variables, loops, branches, selection, jumps, methods, arrays],
  });
