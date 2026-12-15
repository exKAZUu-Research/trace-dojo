import { extractBlanks } from '../fillInBlank/blanks';
import { supportsRule } from '../generation/rules';
import type { ChallengeFormat, GenerationRule, GenerationRules } from '../generation/types';
import type { CourseManifest, ExerciseFormat, ExerciseMode, LectureManifest, Problem } from './manifest';

const formatNames = { regular: '通常', fillInBlank: '穴埋め', bugFix: 'バグ修正' };

export interface Source extends Problem {
  sourceId: string;
  courseId: string;
  lectureIndex: number;
}

export interface MainEntry extends Pick<Problem, 'title' | 'program'> {
  id: string;
  sourceId: string;
  lectureId?: string;
  courseId: string;
  format: ExerciseFormat;
  seed?: string;
  language: CourseManifest['language'];
  selectors: readonly GenerationRule[];
}

type Candidates = Record<ExerciseFormat, string[]>;

export interface ResolvedLecture {
  index: number;
  id?: string;
  title: string;
  main: string[];
  practice: Candidates;
  challenge: Candidates;
}

interface Catalog {
  sourcesById: Map<string, Source>;
  mainEntriesById: Map<string, MainEntry>;
  coursesById: Map<string, CourseManifest>;
  lecturesByCourse: Map<string, ResolvedLecture[]>;
  practiceIds: Set<string>;
  challengeIds: Set<string>;
  mainSourceIds: Set<string>;
}

// code-gauge-allow functionCognitiveComplexity -- Main and exercise selections must resolve keys against the same course and lecture slot.
// code-gauge-allow functionNcss -- Resolving a lecture updates the shared main index and all three membership sets used to admit saved sessions.
export function resolveCourses(courses: readonly CourseManifest[]): Catalog {
  const { coursesById, sourcesById } = indexCourses(courses);
  const mainEntriesById = new Map<string, MainEntry>();
  const practiceIds = new Set<string>();
  const challengeIds = new Set<string>();
  const mainSourceIds = new Set<string>();

  const lecturesByCourse = new Map<string, ResolvedLecture[]>();
  for (const course of courses) {
    const lectures = course.lectures.map((lecture, index) => resolveLecture(course, lecture, index));
    lecturesByCourse.set(course.id, lectures);
  }

  return { sourcesById, mainEntriesById, coursesById, lecturesByCourse, practiceIds, challengeIds, mainSourceIds };

  function resolveLecture(course: CourseManifest, lecture: LectureManifest, index: number): ResolvedLecture {
    const lookup = (key: string): Source => {
      const source = sourcesById.get(course.problemIdPrefix + key);
      if (!source || source.courseId !== course.id || source.lectureIndex !== index)
        throw new Error(`Unknown problem: ${course.id}/${index}/${key}`);
      return source;
    };
    const main = lecture.main.map((item) => {
      const source = lookup(item.key);
      const entry = resolveMain(course, lecture, source, item);
      if (
        mainEntriesById.has(entry.id) ||
        (sourcesById.has(entry.id) && !(item.format === 'regular' && entry.id === source.sourceId))
      )
        throw new Error(`Duplicate exercise ID: ${entry.id}`);
      mainEntriesById.set(entry.id, entry);
      mainSourceIds.add(source.sourceId);
      return entry.id;
    });
    const select = (mode: ExerciseMode, ids: Set<string>): Candidates => {
      const candidates = (format: ExerciseFormat): string[] =>
        (lecture[mode]?.[format] ?? []).map((key) => {
          const source = lookup(key);
          if (format !== 'regular') generationRulesFor(source, format, course.language, lecture.id);
          if (mode === 'practice' && format === 'regular' && extractBlanks(source.program).answers.length > 0)
            throw new Error(`Practice definition contains blanks: ${source.sourceId}`);
          ids.add(source.sourceId);
          return source.sourceId;
        });
      return { regular: candidates('regular'), fillInBlank: candidates('fillInBlank'), bugFix: candidates('bugFix') };
    };
    return {
      index,
      id: lecture.id,
      title: lecture.title ?? `第${index + 1}回`,
      main,
      practice: select('practice', practiceIds),
      challenge: select('challenge', challengeIds),
    };
  }
}

// code-gauge-allow functionCognitiveComplexity -- Lecture IDs are unique within a course, while every source must be indexed globally before checking main ID collisions.
function indexCourses(courses: readonly CourseManifest[]): Pick<Catalog, 'coursesById' | 'sourcesById'> {
  const coursesById = new Map<string, CourseManifest>();
  const sourcesById = new Map<string, Source>();
  for (const course of courses) {
    if (coursesById.has(course.id)) throw new Error(`Duplicate course ID: ${course.id}`);
    coursesById.set(course.id, course);
    const lectureIds = new Set<string>();
    for (const [lectureIndex, lecture] of course.lectures.entries()) {
      if (lecture.id) {
        if (lectureIds.has(lecture.id)) throw new Error(`Duplicate lecture ID: ${course.id}/${lecture.id}`);
        lectureIds.add(lecture.id);
      }
      for (const [key, problem] of Object.entries(lecture.problems)) {
        const sourceId = course.problemIdPrefix + key;
        if (sourcesById.has(sourceId)) throw new Error(`Duplicate source ID: ${sourceId}`);
        sourcesById.set(sourceId, { ...problem, sourceId, courseId: course.id, lectureIndex });
      }
    }
  }
  return { coursesById, sourcesById };
}

function resolveMain(
  course: CourseManifest,
  lecture: LectureManifest,
  source: Source,
  item: LectureManifest['main'][number]
): MainEntry {
  const { sourceId, title, program } = source;
  const id = item.id ?? `${sourceId}-${item.format}`;
  return {
    id,
    sourceId,
    format: item.format,
    courseId: course.id,
    lectureId: lecture.id,
    seed: item.seed ?? (course.mainDefaults.seed === 'exerciseId' ? id : undefined),
    language: course.language,
    selectors: item.format === 'regular' ? [] : generationRulesFor(source, item.format, course.language, lecture.id),
    title: course.mainDefaults.title === 'original' ? title : `${formatNames[item.format]} · ${title}`,
    program,
  };
}

export function generationRulesFor(
  source: Source,
  format: ChallengeFormat,
  language: CourseManifest['language'],
  lectureId?: string
): GenerationRules {
  const rules = source.generation?.[format];
  const location = `${source.courseId}/${lectureId ?? source.lectureIndex}/${source.sourceId}/${format}`;
  if (!rules?.length) throw new Error(`Missing generation rules: ${location}`);
  for (const rule of rules) {
    if (!supportsRule(language, rule))
      throw new Error(`Unsupported rule ${rule.selector} ${rule.context ?? ''}: ${location}`);
  }
  return rules;
}
