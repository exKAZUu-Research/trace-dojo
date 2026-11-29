import type { CourseManifest, ExerciseFormat, LectureManifest } from './manifest';
import { courseManifests, legacyCourseNames } from './registeredCourses';

const formatNames: Record<ExerciseFormat, string> = { regular: '通常', fillInBlank: '穴埋め', bugFix: 'バグ修正' };

export interface MainEntry {
  id: string;
  sourceId: string;
  lectureId: string;
  courseId: string;
  format: ExerciseFormat;
  seed: string;
  language: CourseManifest['language'];
  selectors: LectureManifest['selectors'];
  title: string;
  program: string;
}

const coursesById = new Map<string, CourseManifest>();
export const sourcesById = new Map<string, { title: string; program: string }>();
export const mainEntriesById = new Map<string, MainEntry>();
export const manifestLectureEntries: Record<string, string[][]> = {};

for (const course of courseManifests) {
  if (Object.hasOwn(legacyCourseNames, course.id) || coursesById.has(course.id))
    throw new Error(`Duplicate course ID: ${course.id}`);
  coursesById.set(course.id, course);
  for (const lecture of course.lectures) {
    for (const [name, source] of Object.entries(lecture.sources)) {
      const id = courseProblemId(course.id, name);
      if (sourcesById.has(id)) throw new Error(`Duplicate source ID: ${id}`);
      sourcesById.set(id, source);
    }
  }
}
for (const course of courseManifests) {
  const lectureIds = new Set<string>();
  manifestLectureEntries[course.id] = course.lectures.map((lecture) => {
    if (lectureIds.has(lecture.id)) throw new Error(`Duplicate lecture ID: ${course.id}/${lecture.id}`);
    lectureIds.add(lecture.id);
    for (const mode of Object.values(lecture.banks ?? {})) {
      for (const source of Object.values(mode).flat()) {
        if (!sourcesById.has(courseProblemId(course.id, source)))
          throw new Error(`Unknown bank source: ${course.id}/${source}`);
      }
    }
    return registerEntries(course, lecture);
  });
}

function registerEntries(course: CourseManifest, lecture: LectureManifest): string[] {
  return lecture.main.map((entry) => {
    const { format } = entry;
    const id = courseProblemId(course.id, entry.id ?? `${entry.sourceId}-${format}`);
    const sourceId = courseProblemId(course.id, entry.sourceId);
    const source = sourcesById.get(sourceId);
    if (!source) throw new Error(`Unknown source: ${sourceId} for ${id}`);
    if (mainEntriesById.has(id) || sourcesById.has(id)) throw new Error(`Duplicate exercise ID: ${id}`);
    mainEntriesById.set(id, {
      id,
      sourceId,
      format,
      courseId: course.id,
      lectureId: lecture.id,
      seed: entry.seed ?? id,
      language: course.language,
      selectors: lecture.selectors,
      title: `${formatNames[format]} · ${source.title}`,
      program: source.program,
    });
    return id;
  });
}

export function courseProblemId(courseId: string, name: string): string {
  const prefix = courseId + '-';
  return name.startsWith(prefix) ? name : prefix + name;
}

export function isManifestCourse(courseId: string): boolean {
  return coursesById.has(courseId);
}

export function getCourseLanguage(courseId: string): CourseManifest['language'] {
  return coursesById.get(courseId)?.language ?? 'java';
}

export function getMainEntry(courseId: string, lectureId: string, problemId: string): MainEntry | undefined {
  const entry = mainEntriesById.get(problemId);
  return entry?.courseId === courseId && entry.lectureId === lectureId ? entry : undefined;
}

export function getLectureManifest(courseId: string, lectureId: string): LectureManifest | undefined {
  return coursesById.get(courseId)?.lectures.find(({ id }) => id === lectureId);
}

export function getLectureTitle(courseId: string, lectureId: string): string | undefined {
  return getLectureManifest(courseId, lectureId)?.title;
}
