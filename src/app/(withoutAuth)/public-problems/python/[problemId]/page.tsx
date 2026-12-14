import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { courseIdToName } from '@/problems/courses/definitions';
import { type PublicProblem, publicProblems } from '@/problems/publicProblems';

import { PublicProblemPageOnClient } from './pageOnClient';

interface Props {
  params: Promise<{ problemId: string }>;
}

export const dynamicParams = false;

export function generateStaticParams(): { problemId: string }[] {
  return publicProblems.map(({ id }) => ({ problemId: id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { problemId } = await params;
  return { title: findProblem(problemId).title };
}

const PublicProblemPage = async ({ params }: Props): Promise<React.ReactNode> => {
  const { problemId } = await params;
  const problem = findProblem(problemId);
  return (
    <PublicProblemPageOnClient
      key={problem.id}
      courseName={courseIdToName[problem.courseId]}
      lectureNumber={problem.lectureIndex + 1}
      programTemplate={problem.programTemplate}
      title={problem.title}
    />
  );
};

function findProblem(problemId: string): PublicProblem {
  return publicProblems.find(({ id }) => id === problemId) ?? notFound();
}

export default PublicProblemPage;
