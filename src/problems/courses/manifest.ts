import type { ChallengeFormat, GenerationRules } from '../generation/types';

export type CourseLanguage = keyof typeof languageNames;
export const languageNames = {
  java: 'Java',
  javascript: 'JavaScript',
  python: 'Python',
  rust: 'Rust',
  typescript: 'TypeScript',
  kotlin: 'Kotlin',
  php: 'PHP',
  haskell: 'Haskell',
  bash: 'Bash',
  c: 'C',
  ruby: 'Ruby',
  dart: 'Dart',
  zig: 'Zig',
  go: 'Go',
} as const;
export const exerciseFormats = ['regular', 'fillInBlank', 'bugFix'] as const;
export type ExerciseFormat = 'regular' | ChallengeFormat;
export type ExerciseMode = 'practice' | 'challenge';
export type ConfiguredLectureIds = Record<string, readonly (string | undefined)[]>;

export interface Problem {
  title: string;
  program: string;
  generation?: Partial<Record<ChallengeFormat, GenerationRules>>;
}

interface MainOptions {
  id?: string;
  seed?: string;
}

export interface MainItem<Key extends string> extends MainOptions {
  key: Key;
  format: ExerciseFormat;
}

type Selection<Key extends string> = Partial<Record<ExerciseFormat, readonly Key[]>>;

export interface LectureManifest<Key extends string = string> {
  id?: string;
  title?: string;
  problems: Record<Key, Problem>;
  main: readonly MainItem<NoInfer<Key>>[];
  practice?: Selection<NoInfer<Key>>;
  challenge?: Selection<NoInfer<Key>>;
}

export interface CourseManifest<Id extends string = string> {
  id: Id;
  title: string;
  language: CourseLanguage;
  problemIdPrefix: string;
  mainDefaults: { title: 'original' | 'withFormat'; seed: 'session' | 'exerciseId' };
  linkAvailability: 'always' | 'afterFirstVisit';
  regularChallengeResume: 'availableProgram' | 'currentList';
  resetsEachTerm?: true;
  lectures: readonly LectureManifest[];
}

type MainHelper<Key extends string> = (key: Key, options?: MainOptions) => MainItem<Key>;

export function mainItemsFor<Key extends string>(
  _problems: Record<Key, Problem>
): Record<ExerciseFormat, MainHelper<Key>> {
  const item =
    (format: ExerciseFormat) =>
    (key: Key, options?: MainOptions): MainItem<Key> => ({
      key,
      format,
      ...options,
    });
  return { regular: item('regular'), fillInBlank: item('fillInBlank'), bugFix: item('bugFix') };
}

export function defineLecture<Key extends string>(lecture: LectureManifest<Key>): LectureManifest<Key> {
  return lecture;
}

export function defineCourse<Id extends string>(course: CourseManifest<Id>): CourseManifest<Id> {
  return course;
}
