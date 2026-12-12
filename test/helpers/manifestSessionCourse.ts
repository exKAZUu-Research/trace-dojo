import { problems } from '../../src/problems/catalog/java/tuBeginner1/01-movement/problems';
import type { CourseManifest } from '../../src/problems/courses/manifest';

const generation = {
  fillInBlank: [{ selector: 'call' }],
  bugFix: [{ selector: 'call' }],
} as const;

export const manifestSessionCourse: CourseManifest = {
  id: 'drawingFixture',
  title: 'Drawing',
  language: 'java',
  problemIdPrefix: 'drawingFixture-',
  mainDefaults: { title: 'withFormat', seed: 'exerciseId' },
  linkAvailability: 'always',
  challengeAccess: 'currentList',
  regularChallengeResume: 'currentList',
  lectures: [
    {
      id: 'movement',
      title: 'Movement',
      problems: {
        corner: { title: 'Corner', program: problems.turnRight.program, generation },
        straight: { title: 'Straight', program: problems.straight.program, generation },
      },
      main: [
        { key: 'corner', format: 'regular' },
        { key: 'corner', format: 'fillInBlank' },
        { key: 'corner', format: 'bugFix', seed: 'seed-for-corner-repair' },
      ],
    },
  ],
};
