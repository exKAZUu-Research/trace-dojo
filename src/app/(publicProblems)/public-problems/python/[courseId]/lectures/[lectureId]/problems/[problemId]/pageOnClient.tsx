'use client';

import { ProblemSessionPage } from '@/components/problem/ProblemSessionPage';
import { type PublicLectureLocation, publicProblemHeader } from '@/problems/publicProblemPaths';

import type { ProblemSession } from '../../../../../../../../../../db/schema';

interface Props {
  location: PublicLectureLocation;
  title: string;
  initialProblemSession: ProblemSession;
  programTemplate: string;
}

export const PublicProblemPageOnClient: React.FC<Props> = ({ location, title, ...props }) => (
  <ProblemSessionPage
    header={publicProblemHeader(location, title)}
    programmingLanguageId="python"
    stepModeTooltip="1行ずつ、確実に問題を解けます。"
    {...props}
  />
);
