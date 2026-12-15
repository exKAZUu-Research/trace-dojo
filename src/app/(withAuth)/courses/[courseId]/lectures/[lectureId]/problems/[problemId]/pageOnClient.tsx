'use client';

import { notFound, useParams } from 'next/navigation';
import { useEffect } from 'react';
import { useImmer } from 'use-immer';

import { ProblemPreparation } from '@/components/problem/ProblemPreparation';
import { ProblemSessionPage } from '@/components/problem/ProblemSessionPage';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import type { MainEntry } from '@/problems/courses/resolveCourses';
import { generateMainInBrowser } from '@/problems/generation/generateInBrowser';
import { generatedProblemSchema, type GeneratedProblemSnapshot } from '@/problems/generation/snapshot';
import type { CourseId, ProblemId } from '@/problems/problemData';
import { courseIdToName, getLectureTitle, problemIdToName } from '@/problems/problemData';
import { isTraceProblemType } from '@/types';

import type { ProblemSession } from '../../../../../../../../../db/schema';

interface Props {
  initialProblemSession: ProblemSession;
  userId: string;
  lastSubmittedCode?: string;
  mainEntry: MainEntry;
}

interface GeneratedProps extends Props {
  format: 'fillInBlank' | 'bugFix';
}

interface PreparedProps extends Props {
  readyProblem?: GeneratedProblemSnapshot;
}

export const ProblemPageOnClient: React.FC<Props> = (props) => {
  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  const key = JSON.stringify([
    props.userId,
    params.courseId,
    params.lectureId,
    params.problemId,
    props.initialProblemSession.id,
  ]);
  const entry = props.mainEntry;
  if (!matchesRoute(props, params)) notFound();
  if (entry.format !== 'regular') {
    const stored = props.initialProblemSession.generatedProblem;
    if (!stored) return <GeneratedSession key={key} {...props} format={entry.format} />;
    let snapshot: GeneratedProblemSnapshot;
    try {
      snapshot = generatedProblemSchema.parse(JSON.parse(stored));
    } catch {
      return <ProblemPreparation failed />;
    }
    return <CourseProblemSessionPage key={key} {...props} readyProblem={snapshot} />;
  }
  return <CourseProblemSessionPage key={key} {...props} />;
};

const GeneratedSession: React.FC<GeneratedProps> = ({ format, ...props }) => {
  const entry = props.mainEntry;
  const { mutateAsync: admit } = backendTrpcReact.admitGeneratedProblem.useMutation();
  const { problemVariablesSeed: seed, id: sessionId } = props.initialProblemSession;
  const [result, setResult] = useImmer<{ snapshot?: GeneratedProblemSnapshot } | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void (async () => {
      let snapshot: GeneratedProblemSnapshot | undefined;
      try {
        const candidate = await generateMainInBrowser({
          kind: 'main',
          resampleNumbers: entry.seed === undefined,
          programTemplate: entry.program,
          language: entry.language,
          seed,
          selectors: entry.selectors,
          format,
        });
        if (active && candidate)
          snapshot = await admit({ sessionId, problemId: entry.id, problemFormat: format, snapshot: candidate });
      } catch (error) {
        console.error(error);
      } finally {
        if (active) setResult({ snapshot });
      }
    })();
    return () => {
      active = false;
    };
  }, [admit, entry, format, seed, sessionId, setResult]);
  if (!result?.snapshot) return <ProblemPreparation failed={Boolean(result)} />;
  return <CourseProblemSessionPage {...props} readyProblem={result.snapshot} />;
};

const CourseProblemSessionPage: React.FC<PreparedProps> = ({ mainEntry, readyProblem, ...props }) => {
  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  const { format } = mainEntry;
  return (
    <ProblemSessionPage
      generated={
        readyProblem && format !== 'regular'
          ? {
              format,
              problemId: mainEntry.id,
              programmingLanguageId: 'java',
              snapshot: readyProblem,
              lastSubmittedCode: props.lastSubmittedCode,
              draftContext: {
                userId: props.userId,
                mode: 'ordinary',
                problemFormat: format,
                courseId: params.courseId,
                lectureId: params.lectureId,
                problemId: params.problemId,
                sessionId: props.initialProblemSession.id,
                seed: props.initialProblemSession.problemVariablesSeed,
              },
            }
          : undefined
      }
      header={{
        courseHref: `/courses/${params.courseId}`,
        courseName: courseIdToName[params.courseId],
        lectureHref: `/courses/${params.courseId}/lectures/${params.lectureId}`,
        lectureTitle: getLectureTitle(params.courseId, params.lectureId) ?? '',
        title: problemIdToName[params.problemId],
      }}
      initialProblemSession={props.initialProblemSession}
      programTemplate={mainEntry.program}
      programmingLanguageId="java"
      stepModeTooltip="減点になりますが、確実に問題を解けます。"
    />
  );
};

const matchesRoute = (
  props: Props,
  { courseId, lectureId, problemId }: { courseId: string; lectureId: string; problemId: string }
): boolean => {
  const { problemType } = props.initialProblemSession;
  const entry = props.mainEntry;
  return (
    entry.courseId === courseId &&
    entry.lectureId === lectureId &&
    entry.id === problemId &&
    props.initialProblemSession.problemId === problemId &&
    (entry.format === 'regular' ? isTraceProblemType(problemType) : entry.format === problemType)
  );
};
