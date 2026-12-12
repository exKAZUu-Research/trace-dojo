import { getExerciseCandidates } from '../courses/exerciseCandidates';
import { practiceIds, sourcesById } from '../courses/mainEntries';

export const practiceDefinitions = [...practiceIds].map((id) => ({ id, ...sourcesById.get(id)! }));
export const practiceIdToDefinition = Object.fromEntries(
  practiceDefinitions.map((definition) => [definition.id, definition])
);

export function getPracticeProblemIds(courseId: string, lectureId: string): string[] {
  return getExerciseCandidates(courseId, lectureId, 'practice', 'regular');
}
