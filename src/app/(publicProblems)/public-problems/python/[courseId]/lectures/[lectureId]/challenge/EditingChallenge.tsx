'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useState } from 'react';

import { FillInBlankBody } from '@/components/problem/FillInBlankBody';
import { Center, Spinner, Text, VStack } from '@/infrastructures/useClient/chakra';
import { gradeInBrowser } from '@/problems/fillInBlank/gradeInBrowser';
import { generatePythonInBrowser } from '@/problems/generation/languages/python/generateInBrowser';
import type { PublicProblem } from '@/problems/publicProblems';
import {
  completeEditingChallenge,
  type EditingChallenge as StoredChallenge,
  endEditingChallenge,
  readEditingChallenge,
  saveEditingChallenge,
} from '@/problems/publicProgress';

interface Props {
  challengeKey: string;
  courseId: string;
  lectureId: string;
  lecturePath: string;
  format: 'fillInBlank' | 'bugFix';
  problems: PublicProblem[];
  renderHeader: (problemId: string) => React.ReactNode;
  /** Called when no problem of the lecture yields an exercise of the format. */
  onUnavailable: () => void;
}

/** A fill-in-blank or bug-fix challenge, which the browser generates and keeps in localStorage. */
export const EditingChallenge: React.FC<Props> = (props) => {
  const { challengeKey, format, problems } = props;
  const router = useRouter();
  const [challenge, setChallenge, failed] = useStoredOrDrawnChallenge(props);

  if (failed) return <Text role="alert">問題を取得できませんでした。ページを再読み込みしてください。</Text>;
  if (!challenge)
    return (
      <Center py={10}>
        <Spinner label="問題を準備しています" />
      </Center>
    );
  return (
    <VStack key={challenge.sessionId} align="stretch" spacing={4}>
      {props.renderHeader(challenge.problemId)}
      <FillInBlankBody
        programmingLanguageId="python"
        draftContext={{
          userId: 'public',
          mode: 'challenge',
          ...(format === 'bugFix' ? { problemFormat: 'bugFix' as const } : {}),
          courseId: props.courseId,
          lectureId: props.lectureId,
          problemId: challenge.problemId,
          sessionId: challenge.sessionId,
        }}
        problem={{ problemFormat: format, ...challenge.problem }}
        gradeCode={async (code) =>
          await gradeInBrowser(
            challenge.problem,
            code,
            async (status) => {
              if (status === 'correct') completeEditingChallenge(challengeKey, challenge.sessionId);
            },
            'python'
          )
        }
        completionActions={[
          {
            label: '終わる',
            onClick: () => {
              endEditingChallenge(challengeKey, challenge.sessionId);
              router.push(props.lecturePath);
            },
          },
          {
            label: '次の問題へ',
            colorScheme: 'brand',
            onClick: async () => {
              const next = await drawExercise(format, problems, challenge.problemId);
              if (!next) throw new Error('この授業回には現在出題できる問題がありません。');
              setChallenge(saveEditingChallenge(challengeKey, next));
            },
          },
        ]}
        completionMessage="正解です！次の問題へ進めます。"
        isCompleted={challenge.completed}
      />
    </VStack>
  );
};

/** The challenge left unended in localStorage, or else a newly generated one; undefined until either is ready. */
// code-gauge-allow functionCognitiveComplexity -- The cancellation checks around the asynchronous draw belong to the effect that starts it.
function useStoredOrDrawnChallenge({
  challengeKey,
  format,
  problems,
  onUnavailable,
}: Props): [StoredChallenge | undefined, (challenge: StoredChallenge) => void, boolean] {
  const [challenge, setChallenge] = useState<StoredChallenge>();
  const [failed, setFailed] = useState(false);
  const reportUnavailable = useEffectEvent(onUnavailable);

  useEffect(() => {
    const stored = readEditingChallenge(challengeKey);
    if (stored && !stored.ended) {
      // oxlint-disable-next-line react/set-state-in-effect -- the challenge lives in localStorage, which the server cannot read
      setChallenge(stored);
      return;
    }
    let cancelled = false;
    const draw = async (): Promise<void> => {
      try {
        const drawn = await drawExercise(format, problems, stored?.problemId);
        // A draw that the page no longer waits for must not replace the problem that the page shows.
        if (cancelled) return;
        if (drawn) setChallenge(saveEditingChallenge(challengeKey, drawn));
        else reportUnavailable();
      } catch (error) {
        console.error(error);
        if (!cancelled) setFailed(true);
      }
    };
    void draw();
    return () => {
      cancelled = true;
    };
  }, [challengeKey, format, problems]);
  return [challenge, setChallenge, failed];
}

/** Generates an exercise from a problem other than the previous one, as the course pages' challenge mode does. */
async function drawExercise(
  format: 'fillInBlank' | 'bugFix',
  problems: PublicProblem[],
  previousProblemId: string | undefined
): Promise<Awaited<ReturnType<typeof generatePythonInBrowser>>> {
  const problemIds = problems.map(({ id }) => id);
  const candidates = problemIds.length > 1 ? problemIds.filter((id) => id !== previousProblemId) : problemIds;
  return await generatePythonInBrowser({ problemIds: candidates, seed: crypto.randomUUID(), format });
}
