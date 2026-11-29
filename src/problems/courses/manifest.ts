import type { ChallengeFormat, Selector } from '../generation/types';

export type ExerciseFormat = 'regular' | ChallengeFormat;
export type ExerciseMode = 'practice' | 'challenge';

export interface LectureManifest<SourceId extends string = string> {
  id: string;
  title: string;
  sources: Record<SourceId, { title: string; program: string }>;
  selectors: Selector[];
  main: {
    sourceId: SourceId;
    format: ExerciseFormat;
    id?: string;
    seed?: string;
  }[];
  banks?: Partial<Record<ExerciseMode, Partial<Record<ExerciseFormat, SourceId[]>>>>;
}

export interface CourseManifest {
  id: string;
  title: string;
  language: 'java' | 'javascript';
  lectures: LectureManifest[];
}
