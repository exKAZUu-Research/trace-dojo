import type { ChallengeFormat, GenerationRules } from '../../generation/types';
import { generation } from '../java/selectors';
import type { PythonCourseId } from './types';

/** The constructs each lecture's fill-in-blank and bug-fix exercises may edit, the same as in its Java lecture. */
export const pythonLectureGeneration: Record<PythonCourseId, Record<ChallengeFormat, GenerationRules>[]> = {
  tuBeginner1: [
    generation.basics,
    generation.variables,
    generation.loops,
    generation.branches,
    generation.selection,
    generation.jumps,
    generation.methods,
    generation.arrays,
  ],
  tuBeginner2: [
    generation.arrays,
    generation.objects,
    generation.modifiers,
    generation.modifiers,
    generation.modifiers,
    generation.modifiers,
    generation.exceptions,
    generation.exceptions,
  ],
};
