'use client';

import type { ExerciseFormat } from '@/problems/courses/manifest';

import { ExerciseModePageOnClient } from '../ExerciseModePageOnClient';

interface Props {
  initialFormat?: ExerciseFormat;
  availableFormats?: readonly ExerciseFormat[];
}

export const ChallengePageOnClient: React.FC<Props> = ({ initialFormat, availableFormats }) => (
  <ExerciseModePageOnClient mode="challenge" initialFormat={initialFormat} availableFormats={availableFormats} />
);
