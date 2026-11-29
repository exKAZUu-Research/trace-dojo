import { ordinaryPrograms } from '../../src/problems/catalog/java/regular';
import type { CourseManifest } from '../../src/problems/courses/manifest';

export const manifestSessionCourse: CourseManifest = {
  id: 'drawingFixture',
  title: 'Drawing',
  language: 'java',
  lectures: [
    {
      id: 'movement',
      title: 'Movement',
      selectors: ['call'],
      sources: {
        corner: { title: 'Corner', program: ordinaryPrograms.turnRight },
        straight: { title: 'Straight', program: ordinaryPrograms.straight },
      },
      main: [
        { sourceId: 'corner', format: 'regular' },
        { sourceId: 'corner', format: 'fillInBlank' },
        { sourceId: 'corner', format: 'bugFix', seed: 'seed-for-corner-repair' },
      ],
    },
  ],
};
