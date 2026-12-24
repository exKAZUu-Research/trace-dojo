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
  regularChallengeResume: 'currentList',
  resetsEachTerm: true,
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

export const javascriptSessionCourse: CourseManifest = {
  ...manifestSessionCourse,
  id: 'javascriptFixture',
  problemIdPrefix: 'javascriptFixture-',
  language: 'javascript',
  resetsEachTerm: undefined,
  lectures: [
    {
      ...manifestSessionCourse.lectures[0],
      problems: {
        corner: {
          title: 'Turn and step',
          generation,
          program: `const t = new Turtle(3, 3);
t.前に進む();
t.右を向く();
t.後に戻る();
t.左を向く();`,
        },
      },
      challenge: { regular: ['corner'], fillInBlank: ['corner'], bugFix: ['corner'] },
    },
  ],
};
